/*
 * THE COMPARATOR'S LANES: what one worker's run compares.
 *
 * run.ts is the comparator and is not duplicated per worker - the owner's brief says to use the
 * existing comparator, not to write another. What differs between workers is four things, and they
 * are the four a lane declares:
 *
 *   1. `fixtureModels`  - the models whose rows are id-resolved through `legacy_id` and whose counts
 *                         assert, from BOTH databases, that the declared starting point landed;
 *   2. `rules`          - the normalisation allowlist, per route and per JSON pointer. A rule that
 *                         matches nothing in a whole run still fails the run, per lane;
 *   3. `moneyPointers`  - which pointers are money, so a money difference is tagged as money. Money
 *                         is never normalised and never compared within an epsilon;
 *   4. `plan`           - the request plans, built from the MongoDB side's OWN ROWS rather than from
 *                         a chosen sample, so adding a building to the fixture adds requests.
 *
 * The `m1c` lane is M1c's four constants, imported from where they already live, so M1c's run is
 * byte-for-byte the run it was: `AB_LANE` defaults to `m1c` and M1c's gate passes nothing.
 *
 * THE PRINCIPAL, which is new and is the reason this file exists at all rather than a second
 * `buildRequests`. M1c's aggregate is scoped by company alone, so one header carried it. A manager
 * is scoped by his StaffAssignments, an owner by his Ownerships and a utility admin by his
 * membership - and each of those is a ROW WHOSE ID DIFFERS BETWEEN THE TWO SIDES. So a request
 * declares its principal in MONGODB ids (`as`), and run.ts resolves it per side exactly as it
 * resolves a `{Model:mongoId}` placeholder in the path. Without that, every manager route answers
 * `200 {"data":[]}` on both sides - identical, and proving nothing - which is the trap M1c already
 * recorded for the opaque `company_id`.
 */
import { MONEY_POINTERS, NORMALISATION_RULES, type NormalisationRule } from "./normalisation";
import { CORE_MANAGER_RULES } from "./rules-core-manager";
import { FINANCIAL_MANAGER_RULES } from "./rules-financial-manager";
import { REPORTS_MANAGER_RULES } from "./rules-reports-manager";
/*
 * M2 worker `m2-financial-manager`'s two DATA files, read rather than re-typed:
 *   - the declared table set, so the comparator's fixture models and the migration's table list are
 *     ONE list. Two copies of a model list is how a starting-point assertion starts asserting the
 *     wrong starting point.
 *   - the money pointer map, DERIVED from response bodies by scripts/m2/derive-money-pointers.mjs.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const FINANCIAL_MANAGER_SET = require("../m2/model-set-financial-manager.json") as { models: string[] };
// eslint-disable-next-line @typescript-eslint/no-var-requires
const FINANCIAL_MANAGER_MONEY = (require("../m2/money-pointers-financial-manager.json") as { pointers: Record<string, string> }).pointers;
/*
 * M2 worker `m2-reports-manager`'s two DATA files, read rather than re-typed, for the same reason.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const REPORTS_MANAGER_SET = require("../m2/model-set-reports-manager.json") as { models: string[] };
// eslint-disable-next-line @typescript-eslint/no-var-requires
const REPORTS_MANAGER_MONEY = (require("../m2/money-pointers-reports-manager.json") as { pointers: Record<string, string> }).pointers;

/** The principal a request is made as, in MONGODB ids. run.ts resolves each per side. */
export type Principal = {
  /** A `User` row's MongoDB `_id`. The harness puts it on `req.user.id`. */
  userMongoId: string;
  /** The role `req.user` carries, which the application's own `checkRole` then judges. */
  role: string;
  /** `Building` rows' MongoDB `_id`s: what the real `authenticate` reads out of StaffAssignment. */
  buildingMongoIds?: string[];
};

export type LogicalRequest = {
  /** The enumerated route path this request exercises, exactly as the harness registers it. */
  route: string;
  /** A name a person can read, used as the difference key. */
  name: string;
  /** Path, with `{Model:mongoId}` placeholders resolved per side. */
  template: string;
  reason: string;
  /** Absent for M1c: the harness then carries its default req.user and nothing changes. */
  as?: Principal;
};

/** What a lane's plan is built from: the MongoDB side's own rows. */
export type PlanContext = {
  /** The MongoDB side's database handle, for any collection a lane's plan needs. */
  db: { collection: (name: string) => { find: (q: unknown) => { sort: (s: unknown) => { toArray: () => Promise<Array<Record<string, unknown>>> }; toArray: () => Promise<Array<Record<string, unknown>>> } } };
  companies: Array<Record<string, unknown>>;
  buildings: Array<Record<string, unknown>>;
  units: Array<Record<string, unknown>>;
};

export type Lane = {
  name: string;
  fixtureModels: readonly string[];
  /** Model -> MongoDB collection name, for the models whose collection is NOT the model name. */
  mongoCollections?: Record<string, string>;
  rules: NormalisationRule[];
  moneyPointers: Record<string, string>;
  plan: (ctx: PlanContext) => Promise<LogicalRequest[]>;
};

const id = (v: unknown) => String(v);

// =============================================================================================
// m1c - THE COMPANY -> BUILDING -> UNIT AGGREGATE. Unchanged.
// =============================================================================================
const m1c: Lane = {
  name: "m1c",
  fixtureModels: ["Company", "Building", "UnitType", "Unit"],
  rules: NORMALISATION_RULES,
  moneyPointers: MONEY_POINTERS,
  plan: async ({ buildings, units }) => {
    const out: LogicalRequest[] = [];
    out.push({
      route: "/api/v1/admin/buildings",
      name: "the company's buildings, default paging",
      template: "/api/v1/admin/buildings",
      reason: "The list read on the aggregate's root: Company scope, Building rows, and each Building's Unit ids.",
    });
    out.push({
      route: "/api/v1/admin/buildings",
      name: "the company's buildings, page 1 limit 2",
      template: "/api/v1/admin/buildings?page=1&limit=2",
      reason: "The same read with paging, because skip/take are translated by the database and are exactly the kind of thing that moves in a swap.",
    });
    for (const b of buildings) {
      const bid = id(b._id);
      const name = String(b.name);
      out.push({
        route: "/api/v1/admin/buildings/:buildingId",
        name: `building ${name}`,
        template: `/api/v1/admin/buildings/{Building:${bid}}`,
        reason: "The single-record read, for every building in the fixture rather than one.",
      });
      out.push({
        route: "/api/v1/admin/buildings/:buildingId/units",
        name: `units of ${name}`,
        template: `/api/v1/admin/buildings/{Building:${bid}}/units`,
        reason: "The aggregate's leaf list, ordered by floorNumber then unitNumber: the order is the answer.",
      });
      out.push({
        route: "/api/v1/admin/buildings/:buildingId/location",
        name: `location of ${name}`,
        template: `/api/v1/admin/buildings/{Building:${bid}}/location`,
        reason: "The map-pin read (brief 17, R10-C5). No Address row exists on either side under this fixture, so this compares the not-found answer, which is still an answer both sides must agree on.",
      });
      out.push({
        route: "/api/v1/admin/buildings/:buildingId/report",
        name: `report of ${name}`,
        template: `/api/v1/admin/buildings/{Building:${bid}}/report`,
        reason: "The heaviest read on the aggregate: it aggregates across leases, invoices and payments, all empty on both sides under this fixture. Included because a route that 500s on both sides must be SEEN to, not left out.",
      });
    }
    for (const u of units) {
      if (!u.buildingId) continue;
      out.push({
        route: "/api/v1/admin/buildings/:buildingId/units/:unitId",
        name: `unit ${String(u.unitNumber)} of building ${id(u.buildingId)}`,
        template: `/api/v1/admin/buildings/{Building:${id(u.buildingId)}}/units/{Unit:${id(u._id)}}`,
        reason: "Every unit in the fixture, one request each: the leaf single-record read with its unitTypeCatalog and derived occupancy.",
      });
    }
    return out;
  },
};

// =============================================================================================
// m2-core-manager - THE SAME AGGREGATE SEEN THROUGH THREE ROLE SCOPES.
//
// Eight groups, 27 read routes: manager/buildings (8), manager/units (6), manager/owners (5),
// utility/units (3), property-owner/units (2), manager/units-of-measure (1),
// utility/my-companies (1), utility/occupied-units (1).
//
// The plan is built from the fixture's OWN managers, owners, buildings, units, maintenance requests
// and ownerships, so every row the scope admits is asked about rather than a chosen one - and the
// SECOND manager is in the plan on purpose: he is assigned ONE of the four buildings where the first
// is assigned two, so a scope filter that behaved differently on PostgreSQL would have to behave
// differently twice in the same way to hide.
// =============================================================================================
const m2CoreManager: Lane = {
  name: "m2-core-manager",
  fixtureModels: [
    "Company",
    "UtilityCompany",
    "User",
    "UnitType",
    "Building",
    "Facility",
    "Unit",
    "StaffAssignment",
    "Ownership",
    "Tenant",
    "Lease",
    "LeaseTenant",
    "RentSchedule",
    "MaintenanceRequest",
    "Document",
    "Account",
    "PaymentMethod",
    "Invoice",
    "FinancialPayment",
    "OwnerLedgerTransaction",
    "UnitFeeSettings",
    "UnitOfMeasure",
    "UtilityCustomer",
    "UtilityBill",
    "PmBuildingAttachment",
    "RentalUnit",
  ],
  // Phase 0's own tables carry a `@@map`, so their collection name is not their model name.
  mongoCollections: { PmBuildingAttachment: "pm_building_attachments", RentalUnit: "pm_rental_units" },
  // rules-core-manager.ts. Empty on the first run by construction, then filled ONLY with pointers
  // this lane's own run actually produced, with every `model` read back out of the database: a rule
  // written before the difference is seen is a guess, and a rule that matches nothing fails the run.
  rules: CORE_MANAGER_RULES,
  moneyPointers: MONEY_POINTERS,
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const assignments = await ctx.db.collection("StaffAssignment").find({}).sort({ _id: 1 }).toArray();
    const ownerships = await ctx.db.collection("Ownership").find({}).sort({ _id: 1 }).toArray();
    const maintenance = await ctx.db.collection("MaintenanceRequest").find({}).sort({ _id: 1 }).toArray();

    const unitsOf = (buildingId: string) => ctx.units.filter((u) => u.buildingId && id(u.buildingId) === buildingId);

    // ---- the managers, each with the Buildings his own StaffAssignments give him ------------
    const managers = users.filter((u) => u.role === "MANAGER" && !u.isDeleted);
    for (const m of managers) {
      const mine = assignments
        .filter((a) => id(a.userId) === id(m._id) && a.isActive !== false && a.isDeleted !== true)
        .map((a) => id(a.buildingId));
      const as: Principal = { userMongoId: id(m._id), role: "MANAGER", buildingMongoIds: mine };
      const who = String(m.email);
      const scope = `${mine.length} assigned building(s)`;

      out.push({
        route: "/api/v1/manager/buildings",
        name: `manager ${who}: his buildings`,
        template: "/api/v1/manager/buildings",
        reason: `THE SCOPE READ. ${who} has ${scope} of the company's ${ctx.buildings.length}, so this answer is wrong in a way a count cannot hide if the scope filter translates differently: too many rows, too few, or the wrong ones.`,
        as,
      });
      out.push({
        route: "/api/v1/manager/buildings",
        name: `manager ${who}: his buildings, page 1 limit 2`,
        template: "/api/v1/manager/buildings?page=1&limit=2",
        reason: "The same scoped read with paging: skip/take are translated by the database and sit directly on top of the scope filter.",
        as,
      });
      out.push({
        route: "/api/v1/manager/units",
        name: `manager ${who}: his units`,
        template: "/api/v1/manager/units",
        reason: "THE BRIEF 17 READ: the company's Units narrowed to the manager's Buildings AND then narrowed again by `managerUnitIdsOutsidePm` - the Units of his Buildings that hold no RentalUnit role today. The fixture holds pm_building_attachments, so that second narrowing is reached rather than short-circuited.",
        as,
      });
      out.push({
        route: "/api/v1/manager/owners",
        name: `manager ${who}: the owners he can see`,
        template: "/api/v1/manager/owners",
        reason: "The owner register, read through a manager: PROPERTY_OWNER users and their Ownerships.",
        as,
      });
      out.push({
        route: "/api/v1/manager/units-of-measure",
        name: `manager ${who}: the company's units of measure`,
        template: "/api/v1/manager/units-of-measure",
        reason: "A company-scoped list with no building scope at all, in a service that uses the MongoDB-only `isSet` filter (services/stock/units-of-measure.service.ts). Included because that is exactly the shape M1c found 500ing on PostgreSQL.",
        as,
      });

      for (const bid of mine) {
        const b = ctx.buildings.find((x) => id(x._id) === bid);
        const bname = b ? String(b.name) : bid;
        out.push({
          route: "/api/v1/manager/buildings/:buildingId",
          name: `manager ${who}: building ${bname}`,
          template: `/api/v1/manager/buildings/{Building:${bid}}`,
          reason: "The single-record read, for every building the manager is assigned rather than one.",
          as,
        });
        out.push({
          route: "/api/v1/manager/buildings/:buildingId/location",
          name: `manager ${who}: location of ${bname}`,
          template: `/api/v1/manager/buildings/{Building:${bid}}/location`,
          reason: "The map-pin read (brief 17, R10-C5), reached through the manager scope.",
          as,
        });
        out.push({
          route: "/api/v1/manager/buildings/:buildingId/report",
          name: `manager ${who}: report of ${bname}`,
          template: `/api/v1/manager/buildings/{Building:${bid}}/report`,
          reason: "The heaviest read: it aggregates across leases, invoices and payments. Included because a route that fails on both sides must be SEEN to, not left out.",
          as,
        });
        out.push({
          route: "/api/v1/manager/buildings/:buildingId/units",
          name: `manager ${who}: units of ${bname}`,
          template: `/api/v1/manager/buildings/{Building:${bid}}/units`,
          reason: "The leaf list under a building, ordered by floorNumber then unitNumber: the order is the answer.",
          as,
        });
        out.push({
          route: "/api/v1/manager/buildings/:buildingId/maintenance-requests",
          name: `manager ${who}: maintenance requests of ${bname}`,
          template: `/api/v1/manager/buildings/{Building:${bid}}/maintenance-requests`,
          reason: "The building's maintenance list, which joins Unit and User onto MaintenanceRequest.",
          as,
        });
        for (const mr of maintenance.filter((r) => r.buildingId && id(r.buildingId) === bid)) {
          out.push({
            route: "/api/v1/manager/buildings/:buildingId/maintenance-requests/:maintenanceId",
            name: `manager ${who}: maintenance ${id(mr._id)} of ${bname}`,
            template: `/api/v1/manager/buildings/{Building:${bid}}/maintenance-requests/{MaintenanceRequest:${id(mr._id)}}`,
            reason: "Every maintenance request of the manager's buildings, one request each.",
            as,
          });
        }
        for (const u of unitsOf(bid)) {
          const uid = id(u._id);
          const un = String(u.unitNumber);
          out.push({
            route: "/api/v1/manager/buildings/:buildingId/units/:unitId",
            name: `manager ${who}: unit ${un} under ${bname}`,
            template: `/api/v1/manager/buildings/{Building:${bid}}/units/{Unit:${uid}}`,
            reason: "Every unit of the manager's buildings, one request each: the leaf single-record read with its unitTypeCatalog and derived occupancy.",
            as,
          });
          out.push({
            route: "/api/v1/manager/units/:unitId",
            name: `manager ${who}: unit ${un} by id`,
            template: `/api/v1/manager/units/{Unit:${uid}}`,
            reason: "The company-level single-unit read, which composes the Company currency in on top of the core handler (kernel split K-C6).",
            as,
          });
          out.push({
            route: "/api/v1/manager/units/:unitId/assignment",
            name: `manager ${who}: assignment of unit ${un}`,
            template: `/api/v1/manager/units/{Unit:${uid}}/assignment`,
            reason: "The unit's owner assignment: Ownership joined to the owner User, with the owner ledger.",
            as,
          });
          out.push({
            route: "/api/v1/manager/units/:unitId/fee-settings",
            name: `manager ${who}: fee settings of unit ${un}`,
            template: `/api/v1/manager/units/{Unit:${uid}}/fee-settings`,
            reason: "MONEY ON A READ ROUTE: UnitFeeSettings.serviceFeeValue is a ruled Float and `additionalFees` is a Json column, both compared exactly.",
            as,
          });
          out.push({
            route: "/api/v1/manager/units/:unitId/leases",
            name: `manager ${who}: leases of unit ${un}`,
            template: `/api/v1/manager/units/{Unit:${uid}}/leases`,
            reason: "The unit's leases, with their LeaseTenants and rent schedules: eight ruled money Floats on Lease and two on RentSchedule.",
            as,
          });
          out.push({
            route: "/api/v1/manager/units/:unitId/ownerships",
            name: `manager ${who}: ownerships of unit ${un}`,
            template: `/api/v1/manager/units/{Unit:${uid}}/ownerships`,
            reason: "The unit's ownership rows, joined to the owner User.",
            as,
          });
        }
      }

      // The owner reads, once per manager scope, for every owner the fixture holds.
      const owners = users.filter((u) => u.role === "PROPERTY_OWNER" && !u.isDeleted);
      for (const o of owners) {
        const oid = id(o._id);
        const count = ownerships.filter((x) => id(x.ownerId) === oid).length;
        out.push({
          route: "/api/v1/manager/owners/:ownerId",
          name: `manager ${who}: owner ${String(o.email)}`,
          template: `/api/v1/manager/owners/{User:${oid}}`,
          reason: `The single-owner read, for every owner the fixture holds (${count} ownership(s)).`,
          as,
        });
        out.push({
          route: "/api/v1/manager/owners/:ownerId/units",
          name: `manager ${who}: units of owner ${String(o.email)}`,
          template: `/api/v1/manager/owners/{User:${oid}}/units`,
          reason: "The owner's units, through Ownership: a join whose scope is the owner rather than the company.",
          as,
        });
        out.push({
          route: "/api/v1/manager/owners/:ownerId/summary",
          name: `manager ${who}: summary of owner ${String(o.email)}`,
          template: `/api/v1/manager/owners/{User:${oid}}/summary`,
          reason: "The owner's rolled-up position: ownership counts and money totals.",
          as,
        });
        out.push({
          route: "/api/v1/manager/owners/:ownerId/ledger",
          name: `manager ${who}: ledger of owner ${String(o.email)}`,
          template: `/api/v1/manager/owners/{User:${oid}}/ledger`,
          reason: "MONEY ON A READ ROUTE: OwnerLedgerTransaction.amount and .runningBalance are ruled MONEY and are compared exactly, with no epsilon.",
          as,
        });
      }
    }

    // ---- the property-owner portal: every owner reads his OWN units -------------------------
    for (const o of users.filter((u) => u.role === "PROPERTY_OWNER" && !u.isDeleted)) {
      const oid = id(o._id);
      const as: Principal = { userMongoId: oid, role: "PROPERTY_OWNER" };
      const his = ownerships.filter((x) => id(x.ownerId) === oid);
      out.push({
        route: "/api/v1/property-owner/units",
        name: `owner ${String(o.email)}: his own units`,
        template: "/api/v1/property-owner/units",
        reason: `THE SECOND SCOPE: the same Unit rows, scoped by Ownership instead of by StaffAssignment. ${String(o.email)} holds ${his.length} ownership(s), so an empty answer here would be a finding rather than a pass.`,
        as,
      });
      for (const ow of his) {
        if (!ow.unitId) continue;
        out.push({
          route: "/api/v1/property-owner/units/:unitId",
          name: `owner ${String(o.email)}: his unit ${id(ow.unitId)}`,
          template: `/api/v1/property-owner/units/{Unit:${id(ow.unitId)}}`,
          reason: "Every unit the owner owns, one request each: the owner-portal single-record read.",
          as,
        });
      }
    }

    // ---- the utility portal ------------------------------------------------------------------
    // DECLARED REDUCTION: the live source holds NO user whose role is UTILITY_ADMIN and no user with
    // a utilityCompanyId, so `resolveUtilityContext` cannot find a provider account for any real
    // principal. The principal here is the fixture's ADMIN user carrying the UTILITY_ADMIN role, so
    // the application's own `checkRole` admits the request and the handler's own lookup is the thing
    // that answers. What these five routes therefore compare is THE REFUSAL, which is still an answer
    // both sides must agree on - and it is the comparison that found the three utility findings.
    const adminUser = users.find((u) => u.role === "ADMIN" && !u.isDeleted) ?? users[0];
    const utilityAs: Principal = { userMongoId: id(adminUser._id), role: "UTILITY_ADMIN" };
    out.push({
      route: "/api/v1/utility/my-companies",
      name: "utility: the service providers assigned to me",
      template: "/api/v1/utility/my-companies",
      reason: "Reads `User.utilityCompanyIds`, which ADR-055 / ticket 18 turned into the join table `user_utility_company` on the PostgreSQL side. Compared because a field that no longer exists is not a thing a reviewer would notice reading the handler.",
      as: utilityAs,
    });
    out.push({
      route: "/api/v1/utility/occupied-units",
      name: "utility: the occupied units to bill",
      template: "/api/v1/utility/occupied-units",
      reason: "The provider's billing worklist, which goes through `resolveUtilityContext` and then `occupancyUnitWhere`.",
      as: utilityAs,
    });
    for (const u of ctx.units.slice(0, 2)) {
      const uid = id(u._id);
      const un = String(u.unitNumber);
      out.push({
        route: "/api/v1/utility/units/:unitId/billing-context",
        name: `utility: billing context of unit ${un}`,
        template: `/api/v1/utility/units/{Unit:${uid}}/billing-context`,
        reason: "MONEY: the meter readings and the rate the next bill would be computed from.",
        as: utilityAs,
      });
      out.push({
        route: "/api/v1/utility/units/:unitId/pending-bills",
        name: `utility: pending bills of unit ${un}`,
        template: `/api/v1/utility/units/{Unit:${uid}}/pending-bills`,
        reason: "MONEY: the unit's unpaid utility bills and their balances.",
        as: utilityAs,
      });
      out.push({
        route: "/api/v1/utility/units/:unitId/statement-reminder-context",
        name: `utility: statement reminder context of unit ${un}`,
        template: `/api/v1/utility/units/{Unit:${uid}}/statement-reminder-context`,
        reason: "The message context a pending-statement reminder is rendered from.",
        as: utilityAs,
      });
    }

    return out;
  },
};

// =============================================================================================
// m2-financial-manager - THE MONEY LANE SEEN THROUGH THE MANAGER'S SCOPE.
//
// One group, 28 read routes: `manager/financial` (apps/api/scripts/m2/route-inventory.json). Every
// one is a GET; the 35 write routes inside the same `financialRoutes` router are mounted as the
// application mounts them and are never requested.
//
// WHY THIS LANE IS THE HARDER HALF, in one sentence each:
//
//   1. IT IS MONEY. 78 of the schema's 169 ruled Floats land in this lane's 40 tables, every one
//      with a verdict in docs/scripts/money-verdicts/verdicts.json and every one carried at SCALE 1
//      (ticket 34 has not run, the minor-unit columns do not exist, and scaling into a `Float`
//      column would be an undeclared scale change that reddens every money comparison by
//      construction). Money is compared with `===`, never within an epsilon, and its POINTERS are
//      DERIVED from the response bodies rather than hand-typed - see MONEY_POINTERS below.
//
//   2. THE SCOPE IS A ROW SET, NOT A COLUMN. `requireManagerScope` reads `req.user.buildingIds`,
//      which the real `authenticate` hydrates from StaffAssignment, and refuses with 403
//      MANAGER_NO_BUILDING when it is empty. Every id in that set differs between the two sides, so
//      the plan declares its principal in MONGODB ids and run.ts resolves it per side. Without
//      that, EVERY ROUTE HERE ANSWERS 200 WITH AN EMPTY LIST ON BOTH SIDES, compares identical, and
//      proves nothing - and on a money group an empty invoice list is indistinguishable from a
//      company that has not billed anybody.
//
//   3. SO THE PLAN IS BUILT TO MAKE THE SCOPE VISIBLE. Both managers are in it: hassan holds TWO of
//      the company's four buildings and sahra holds ONE, and a FOURTH BUILDING IS ASSIGNED TO
//      NOBODY and carries one invoice of its own. A scope filter that translated differently would
//      have to be wrong twice in the same way, and in a way that also admits the unassigned
//      building's invoice, to hide here. The per-building invoice counts are read off the fixture
//      itself: 41 + 23 for hassan, 28 for sahra, 1 for nobody.
//
// THE DECLARED CAP, because it is a choice and not a measurement. The list routes compare EVERY row
// the scope admits. The single-record routes (`/invoices/:invoiceId` and the rest) are driven from
// the manager's own rows but capped at SINGLE_RECORD_CAP per route per manager, taken as the first
// rows by `_id` ascending - deterministic, from the data, and declared here because four workers
// share four logical cores and 93 invoices x 2 single-record routes x 2 managers x 2 sides is 744
// HTTP round trips for a fact the list reads already carry. Every ROUTE is still compared, which is
// what the coverage claim is about.
// =============================================================================================
const SINGLE_RECORD_CAP = 6;

const m2FinancialManager: Lane = {
  name: "m2-financial-manager",
  fixtureModels: FINANCIAL_MANAGER_SET.models as readonly string[],
  // Phase 0's own tables and the gateway table carry a `@@map`, so their MongoDB collection name is
  // not their model name. Taken from the generated MongoDB client's own `dbName`, never typed twice:
  // a count taken under the wrong name reads 0 and fails the starting-point assertion with a number
  // that was never about the data.
  mongoCollections: {
    PmBuildingAttachment: "pm_building_attachments",
    RentalUnit: "pm_rental_units",
    RentalProfile: "pm_rental_profiles",
    WaafiPayTransaction: "waafipay_transactions",
  },
  rules: FINANCIAL_MANAGER_RULES,
  /*
   * DERIVED FROM RESPONSE BODIES (scripts/m2/money-pointers-financial-manager.json), which is the
   * second improvement taken from the unmerged `m2-core-admin` branch. A hand-written map cannot be
   * trusted for this because the pointer depends on every handler's `include`: that lane's plant
   * changed one `lease.rent_amount` and reddened FOUR pointers, only ONE of which was money-tagged.
   */
  moneyPointers: FINANCIAL_MANAGER_MONEY,
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const F = "/api/v1/manager/financial";
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const assignments = await ctx.db.collection("StaffAssignment").find({}).sort({ _id: 1 }).toArray();
    const accounts = await ctx.db.collection("Account").find({}).sort({ _id: 1 }).toArray();
    const invoices = await ctx.db.collection("Invoice").find({}).sort({ _id: 1 }).toArray();
    const payments = await ctx.db.collection("FinancialPayment").find({}).sort({ _id: 1 }).toArray();
    const ownerInvoices = await ctx.db.collection("OwnerInvoice").find({}).sort({ _id: 1 }).toArray();
    const ownerInvoicePayments = await ctx.db.collection("OwnerInvoicePayment").find({}).sort({ _id: 1 }).toArray();
    const tenants = await ctx.db.collection("Tenant").find({}).sort({ _id: 1 }).toArray();
    const unitById = new Map(ctx.units.map((u) => [id(u._id), u]));

    const managers = users.filter((u) => u.role === "MANAGER" && !u.isDeleted);
    const owners = users.filter((u) => u.role === "PROPERTY_OWNER" && !u.isDeleted);
    const ownerInvoiceMonths = [...new Set(ownerInvoices.map((o) => String(o.periodKey)))].sort();

    for (const m of managers) {
      const mine = assignments
        .filter((a) => id(a.userId) === id(m._id) && a.isActive !== false && a.isDeleted !== true)
        .map((a) => id(a.buildingId));
      const as: Principal = { userMongoId: id(m._id), role: "MANAGER", buildingMongoIds: mine };
      const who = String(m.email);
      const mineSet = new Set(mine);
      const firstBuilding = mine[0];
      // The manager's OWN rows, which is what makes a non-empty body on both sides provable.
      const myInvoices = invoices.filter((i) => i.buildingId && mineSet.has(id(i.buildingId)) && !i.isDeleted);
      const myPayments = payments.filter((p) => {
        const u = p.unitId ? unitById.get(id(p.unitId)) : undefined;
        return u && u.buildingId && mineSet.has(id(u.buildingId)) && !p.isDeleted;
      });
      const myTenants = tenants.filter((t) => !t.isDeleted);
      const scope = `${mine.length} assigned building(s), ${myInvoices.length} invoice(s), ${myPayments.length} payment(s)`;

      // ---- the four list reads whose answer IS the scope ------------------------------------
      out.push({
        route: `${F}/invoices`,
        name: `manager ${who}: his invoices`,
        template: `${F}/invoices`,
        reason: `THE SCOPE READ, AND THE MONEY ONE. ${who} has ${scope} of the company's ${invoices.length} invoices. A non-empty body on BOTH sides is asserted before an identical verdict is believed, because an empty list here compares identical and proves nothing.`,
        as,
      });
      out.push({
        route: `${F}/invoices`,
        name: `manager ${who}: his invoices, page 1 limit 5`,
        template: `${F}/invoices?page=1&limit=5`,
        reason: "Paging sits directly on top of the scope filter, and `skip`/`take` are translated by the database.",
        as,
      });
      out.push({
        route: `${F}/invoices`,
        name: `manager ${who}: his invoices, page 2 limit 5`,
        template: `${F}/invoices?page=2&limit=5`,
        reason:
          "PAGE 2 ON PURPOSE. Where a handler's `orderBy` is not a total order, `skip`/`take` make page 2 a different page on the two engines even when page 1 agrees. This route orders by a non-id column, so page 2 is included to SHOW that rather than assume it. The paged x id-ordered intersection is reported by scripts/m2/find-id-ordered-reads.mjs.",
        as,
      });
      if (firstBuilding)
        out.push({
          route: `${F}/invoices`,
          name: `manager ${who}: his invoices narrowed to one of his own buildings`,
          template: `${F}/invoices?buildingId={Building:${firstBuilding}}`,
          reason: "`applyManagerBuildingId` narrows an assigned building to itself and REFUSES one that is not assigned. The refusal is exercised below; this is the admitted half.",
          as,
        });
      out.push({
        route: `${F}/invoices/kpis`,
        name: `manager ${who}: invoice KPIs`,
        template: `${F}/invoices/kpis`,
        reason: "MONEY AGGREGATES: the rolled-up totals of the scoped invoices. A sum is where a scope error that a list hides becomes a wrong number.",
        as,
      });
      out.push({
        route: `${F}/invoices/bulk-generate/preview`,
        name: `manager ${who}: bulk invoice generation preview`,
        template: `${F}/invoices/bulk-generate/preview?periodStart=2026-11-01&periodEnd=2026-11-30&utilitiesPeriod=SAME_AS_RENT`,
        reason: "MONEY ON A READ ROUTE: what the next bulk run WOULD bill, computed from rent schedules and utility charges. A read whose answer is a future posting.",
        as,
      });
      out.push({
        route: `${F}/payments`,
        name: `manager ${who}: his payments`,
        template: `${F}/payments`,
        reason: "THE OTHER HALF OF THE MONEY: receipts, with their allocations across rent, deposit, water, electricity and waste - six ruled Floats on one row.",
        as,
      });
      out.push({
        route: `${F}/payments`,
        name: `manager ${who}: his payments, page 2 limit 5`,
        template: `${F}/payments?page=2&limit=5`,
        reason: "The paged read on the payment register, for the reason page 2 is in the invoice plan.",
        as,
      });
      out.push({
        route: `${F}/accounts`,
        name: `manager ${who}: the cash and bank accounts`,
        template: `${F}/accounts`,
        reason: "CORE, not Property Management (the owner's cut of 16 November): the books cannot exist without an account. Company-scoped, with no building scope at all - the shape M1c found 500ing on PostgreSQL.",
        as,
      });
      out.push({
        route: `${F}/payment-methods`,
        name: `manager ${who}: the payment methods`,
        template: `${F}/payment-methods`,
        reason: "How money is taken. Company-scoped core.",
        as,
      });
      out.push({
        route: `${F}/bank-deposits`,
        name: `manager ${who}: the bank deposits`,
        template: `${F}/bank-deposits`,
        reason: "MONEY: cash banked, with the from- and to-account ids, which are relation-backed foreign keys on the PostgreSQL side.",
        as,
      });
      out.push({
        route: `${F}/owner-invoices`,
        name: `manager ${who}: the owner invoices`,
        template: `${F}/owner-invoices`,
        reason: "PROPERTY MANAGEMENT MONEY: how the managing agent charges an owner for managing. No manager building filter is applied by this controller, so this read is company-scoped THROUGH a manager - which is the application's own behaviour and is compared rather than assumed.",
        as,
      });
      out.push({
        route: `${F}/owner-invoices/kpis`,
        name: `manager ${who}: owner invoice KPIs`,
        template: `${F}/owner-invoices/kpis?month=${ownerInvoiceMonths[ownerInvoiceMonths.length - 1] ?? "2026-11"}`,
        reason: "The owner-invoice aggregates for a month the fixture actually holds, taken from OwnerInvoice.periodKey rather than from today's date, so the answer is not empty by accident.",
        as,
      });
      out.push({
        route: `${F}/owner-invoices/generate/preview`,
        name: `manager ${who}: owner invoice generation preview`,
        template: `${F}/owner-invoices/generate/preview?month=${ownerInvoiceMonths[ownerInvoiceMonths.length - 1] ?? "2026-11"}`,
        reason: "MONEY ON A READ ROUTE: what the next owner-invoice run WOULD raise, from unit fee settings and the owner ledger.",
        as,
      });
      out.push({
        route: `${F}/owner-invoice-payments`,
        name: `manager ${who}: the owner invoice payments`,
        template: `${F}/owner-invoice-payments`,
        reason: "MONEY: receipts against owner invoices, each carrying two balance SNAPSHOTS (invoiceBalanceAfter, ownerBalanceAfter) - a stored number that must survive the port exactly.",
        as,
      });
      out.push({
        route: `${F}/owner-payments`,
        name: `manager ${who}: the owner payments register`,
        template: `${F}/owner-payments`,
        reason: "The one route of this group that is NOT in `financialRoutes`: Manager.Routes.ts mounts `ownerPaymentsRouter` at /financial/owner-payments BEFORE /financial, and express matches in declaration order.",
        as,
      });
      out.push({
        route: `${F}/utility-charges`,
        name: `manager ${who}: the utility charges`,
        template: `${F}/utility-charges`,
        reason: "MONEY AND A RATE: `ratePerUnit` is a RATE verdict and `amount` is MONEY, and MONEY-VERDICTS.md's kWh case is exactly why the two are not the same kind. Scoped by the manager's buildings through their Units, not by a buildingId column.",
        as,
      });
      out.push({
        route: `${F}/utility-charges/units`,
        name: `manager ${who}: the units a utility charge may be raised on`,
        template: `${F}/utility-charges/units`,
        reason: "The unit picker behind the charge form: his buildings' units, with their live lease and tenant.",
        as,
      });
      /*
       * `type` and `month` are REQUIRED by this route's own query schema. The first version of this
       * plan sent neither, BOTH SIDES ANSWERED `400 {"type":[...],"month":[...]}`, and the
       * comparison was identical ON A MATCHED VALIDATION ERROR - a route in the plan, counted in
       * coverage, proving nothing about the data. The month is taken from the fixture's own charges
       * (28 WATER and 32 ELECTRICITY rows carry a periodEnd in 2026-09), never from today's date.
       */
      for (const type of ["ELECTRICITY", "WATER"]) {
        out.push({
          route: `${F}/utility-charges/report`,
          name: `manager ${who}: the ${type.toLowerCase()} meter report for 2026-09`,
          template: `${F}/utility-charges/report?type=${type}&month=2026-09`,
          reason: `The heaviest read of the group: ${type} meter readings aggregated per unit over the scoped charges, with previous and current readings and the units used. Both required query parameters are supplied and the month is one the fixture holds, so this compares THE REPORT rather than a matched validation error.`,
          as,
        });
      }
      out.push({
        route: `${F}/waafipay/availability`,
        name: `manager ${who}: whether WaafiPay is available`,
        template: `${F}/waafipay/availability`,
        reason: "A read of the company's own gateway settings. Included because a route that answers the same refusal on both sides must be SEEN to, not left out.",
        as,
      });

      // ---- the single-record reads, from the manager's OWN rows, capped and declared ---------
      for (const inv of myInvoices.slice(0, SINGLE_RECORD_CAP)) {
        const iid = id(inv._id);
        out.push({
          route: `${F}/invoices/:invoiceId`,
          name: `manager ${who}: invoice ${String(inv.invoiceNumber)}`,
          template: `${F}/invoices/{Invoice:${iid}}`,
          reason: "MONEY, the single-record read: totalAmount, rentAmount, securityDepositAmount, the three utility amounts, paidAmount and balance - nine ruled Floats on one row, each compared exactly.",
          as,
        });
        out.push({
          route: `${F}/invoices/:invoiceId/reminder-context`,
          name: `manager ${who}: reminder context of invoice ${String(inv.invoiceNumber)}`,
          template: `${F}/invoices/{Invoice:${iid}}/reminder-context`,
          reason: "The money figures a reminder message is rendered from. A read that composes the tenant, the unit and the balance into one answer.",
          as,
        });
      }
      if (myInvoices.length)
        out.push({
          route: `${F}/invoices/:invoiceId/waafi-status/:referenceId`,
          name: `manager ${who}: waafi status of invoice ${String(myInvoices[0].invoiceNumber)}`,
          template: `${F}/invoices/{Invoice:${id(myInvoices[0]._id)}}/waafi-status/no-such-waafi-reference`,
          reason:
            "DECLARED: the fixture holds ZERO WaafiPayTransaction rows (the live source holds none), so no real reference exists on EITHER side and this compares THE NOT-FOUND ANSWER. That is still an answer both sides must agree on - and it is reported in this lane's split as identical-because-both-sides-error, never counted as a reviewer-free pass.",
          as,
        });
      for (const p of myPayments.slice(0, SINGLE_RECORD_CAP)) {
        const pid = id(p._id);
        out.push({
          route: `${F}/payments/:paymentId`,
          name: `manager ${who}: payment ${String(p.receiptNumber)}`,
          template: `${F}/payments/{FinancialPayment:${pid}}`,
          reason: "MONEY: the receipt and its allocation across the five charge kinds. The allocation is the part a port cannot be allowed to round.",
          as,
        });
        out.push({
          route: `${F}/payments/:paymentId/receipt-context`,
          name: `manager ${who}: receipt context of payment ${String(p.receiptNumber)}`,
          template: `${F}/payments/{FinancialPayment:${pid}}/receipt-context`,
          reason: "The figures the printed receipt is rendered from - a verbatim money record in the sense ADR-056 gives the phrase.",
          as,
        });
      }
      for (const a of accounts.slice(0, SINGLE_RECORD_CAP)) {
        out.push({
          route: `${F}/accounts/:accountId`,
          name: `manager ${who}: account ${String(a.name)}`,
          template: `${F}/accounts/{Account:${id(a._id)}}`,
          reason: "MONEY: the account's balance and opening balance, and the ledger account behind it.",
          as,
        });
      }
      for (const oi of ownerInvoices.slice(0, SINGLE_RECORD_CAP)) {
        const oid = id(oi._id);
        out.push({
          route: `${F}/owner-invoices/:ownerInvoiceId`,
          name: `manager ${who}: owner invoice ${String(oi.invoiceNumber)}`,
          template: `${F}/owner-invoices/{OwnerInvoice:${oid}}`,
          reason: "MONEY: the owner invoice with its lines, and OwnerInvoiceLine carries its own ruled Floats.",
          as,
        });
        out.push({
          route: `${F}/owner-invoices/:ownerInvoiceId/message-context`,
          name: `manager ${who}: message context of owner invoice ${String(oi.invoiceNumber)}`,
          template: `${F}/owner-invoices/{OwnerInvoice:${oid}}/message-context`,
          reason: "The figures the owner's message is rendered from.",
          as,
        });
      }
      for (const op of ownerInvoicePayments.slice(0, SINGLE_RECORD_CAP)) {
        const opid = id(op._id);
        out.push({
          route: `${F}/owner-invoice-payments/:paymentId`,
          name: `manager ${who}: owner invoice payment ${String(op.receiptNumber)}`,
          template: `${F}/owner-invoice-payments/{OwnerInvoicePayment:${opid}}`,
          reason: "MONEY: the receipt and its two balance snapshots.",
          as,
        });
        out.push({
          route: `${F}/owner-invoice-payments/:paymentId/message-context`,
          name: `manager ${who}: message context of owner invoice payment ${String(op.receiptNumber)}`,
          template: `${F}/owner-invoice-payments/{OwnerInvoicePayment:${opid}}/message-context`,
          reason: "The figures the owner's receipt message is rendered from.",
          as,
        });
      }
      for (const t of myTenants.slice(0, SINGLE_RECORD_CAP)) {
        out.push({
          route: `${F}/tenants/:tenantId/payment-context`,
          name: `manager ${who}: payment context of tenant ${String(t.displayName)}`,
          template: `${F}/tenants/{Tenant:${id(t._id)}}/payment-context`,
          reason: "MONEY: what this tenant owes and on which invoices - the screen a manager takes a payment from. The outstanding figure is computed, not stored.",
          as,
        });
      }
      for (const o of owners.slice(0, SINGLE_RECORD_CAP)) {
        out.push({
          route: `${F}/owner-invoices/draft`,
          name: `manager ${who}: owner invoice draft for ${String(o.email)}`,
          template: `${F}/owner-invoices/draft?ownerId={User:${id(o._id)}}&month=${ownerInvoiceMonths[ownerInvoiceMonths.length - 1] ?? "2026-11"}`,
          reason:
            "THE ONE ROUTE OF THIS GROUP WHOSE REQUEST VALIDATION IS SHAPED LIKE A MONGODB ID. `ownerInvoiceDraftQuerySchema.ownerId` is " +
            "`z.string().trim().regex(/^[a-f\\d]{24}$/i)` (validation/admin/financial/OwnerInvoiceValidation.ts:9,30). A `cuid()` is " +
            "25 characters and begins with `c`, so the SAME logical request is admitted on the MongoDB side and refused 400 on the " +
            "PostgreSQL side. That is a difference about the PORT, not about the data, and it is declared by name with its content.",
          as,
        });
      }
    }

    /*
     * THE NEGATIVE CONTROL, and it is the reason an identical verdict here means something. The
     * company's fourth building is assigned to NO manager and carries an invoice of its own, so
     * `applyManagerBuildingId` must REFUSE it - for both managers, on both sides. A scope filter
     * that leaked would answer 200 here, and a scope filter that leaked identically on both sides
     * would still be caught, because what is compared is the refusal.
     */
    const assignedBuildings = new Set(assignments.filter((a) => a.isActive !== false && a.isDeleted !== true).map((a) => id(a.buildingId)));
    const unassigned = ctx.buildings.find((b) => !assignedBuildings.has(id(b._id)));
    if (unassigned) {
      for (const m of managers) {
        const mine = assignments
          .filter((a) => id(a.userId) === id(m._id) && a.isActive !== false && a.isDeleted !== true)
          .map((a) => id(a.buildingId));
        out.push({
          route: `${F}/invoices`,
          name: `manager ${String(m.email)}: REFUSED a building he is not assigned (${String(unassigned.name)})`,
          template: `${F}/invoices?buildingId={Building:${id(unassigned._id)}}`,
          reason: `THE NEGATIVE CONTROL: ${String(unassigned.name)} is assigned to no manager and holds an invoice of its own. The expected answer is the application's own refusal, and a 200 on either side would be a scope leak this comparison exists to find.`,
          as: { userMongoId: id(m._id), role: "MANAGER", buildingMongoIds: mine },
        });
      }
    }

    return out;
  },
};

// =============================================================================================
// m2-reports-manager - THE REPORTS, SEEN THROUGH THE MANAGER'S SCOPE.
//
// One group, 23 read routes: `manager/reports` (apps/api/scripts/m2/route-inventory.json). The
// router carries no write route at all.
//
// WHAT IS DIFFERENT ABOUT A REPORT, in one sentence each:
//
//   1. A REPORT IS MADE OF MONEY THAT IS IN NO COLUMN. A collected total, a running balance, an
//      outstanding figure, a profit: computed in the handler from columns the body never shows. So
//      the money pointer map is derived from the bodies AND THEN COMPLETED BY HAND, with every
//      numeric leaf classified (scripts/m2/numeric-pointers-reports-manager.json).
//
//   2. A REPORT READS THE CLOCK. Thirteen of these handlers default their range to "the last N
//      months ending NOW" and three more are "as of now". A request that lets the handler read the
//      clock compares two sides taken milliseconds apart, and a declaration written from it expires
//      at midnight. So EVERY REQUEST HERE PINS ITS RANGE: `from`/`to`, `month`, `asOf`,
//      `fromMonth`/`toMonth`. The window is the fixture's own: the live source's invoices are dated
//      2026-08 to 2026-11 and its accounts open on 2026-07-28. The three reads that take NO date at
//      all (`/outstanding`, `/occupancy-vacancy` and `/dashboard-financials` with no period) are
//      requested as they are, and what in them depends on today is named in the findings.
//
//   3. THE SCOPE IS APPLIED BY 13 OF THE 23 HANDLERS AND NOT BY THE OTHER 10. Thirteen call
//      `managerReportScope` (utils/manager-scope.ts:288), which narrows to the manager's buildings
//      and refuses one that is not his. `tenant-history`, `tenant-statement`, `account-statement`,
//      `stock-valuation`, `utility-profit` and the five `communication/*` reports do not. The plan
//      therefore asks EVERY route that accepts `buildingId` for the building assigned to nobody:
//      on the thirteen the expected answer is the application's refusal, and on the others whatever
//      both sides answer is recorded. That is a fact about the application on BOTH sides, not a
//      difference of the port, and it is reported as a finding rather than compared away.
// =============================================================================================
const REPORTS_MANAGER_TENANT_CAP = 4;
/** The fixture's own window. Pinned, so no request reads the clock. */
const RM_FROM = "2026-07-01";
const RM_TO = "2026-11-25";

const m2ReportsManager: Lane = {
  name: "m2-reports-manager",
  fixtureModels: REPORTS_MANAGER_SET.models as readonly string[],
  mongoCollections: {
    PmBuildingAttachment: "pm_building_attachments",
    RentalUnit: "pm_rental_units",
    RentalProfile: "pm_rental_profiles",
    WaafiPayTransaction: "waafipay_transactions",
    Address: "core_addresses",
    Property: "core_properties",
    Person: "core_persons",
  },
  rules: REPORTS_MANAGER_RULES,
  moneyPointers: REPORTS_MANAGER_MONEY,
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const R = "/api/v1/manager/reports";
    const W = `from=${RM_FROM}&to=${RM_TO}`;
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const assignments = await ctx.db.collection("StaffAssignment").find({}).sort({ _id: 1 }).toArray();
    const accounts = await ctx.db.collection("Account").find({}).sort({ _id: 1 }).toArray();
    const tenants = await ctx.db.collection("Tenant").find({}).sort({ _id: 1 }).toArray();
    const leases = await ctx.db.collection("Lease").find({}).sort({ _id: 1 }).toArray();
    const leaseTenants = await ctx.db.collection("LeaseTenant").find({}).sort({ _id: 1 }).toArray();
    const categories = await ctx.db.collection("ExpenseCategory").find({}).sort({ _id: 1 }).toArray();
    const unitById = new Map(ctx.units.map((u) => [id(u._id), u]));
    const leaseById = new Map(leases.map((l) => [id(l._id), l]));

    const live = (a: Record<string, unknown>) => a.isActive !== false && a.isDeleted !== true;
    const managers = users.filter((u) => u.role === "MANAGER" && !u.isDeleted);
    const assigned = new Set(assignments.filter(live).map((a) => id(a.buildingId)));
    const unassigned = ctx.buildings.find((b) => !assigned.has(id(b._id)));

    /** tenant mongo id -> the buildings his leases' units stand in */
    const buildingsOfTenant = new Map<string, Set<string>>();
    for (const lt of leaseTenants) {
      const lease = leaseById.get(id(lt.leaseId));
      const unit = lease ? unitById.get(id(lease.unitId)) : undefined;
      if (!unit || !unit.buildingId) continue;
      const set = buildingsOfTenant.get(id(lt.tenantId)) ?? new Set<string>();
      set.add(id(unit.buildingId));
      buildingsOfTenant.set(id(lt.tenantId), set);
    }

    // The thirteen handlers that call `managerReportScope`, each with the query that pins its range.
    const scoped: Array<{ path: string; query: string; what: string }> = [
      { path: "dashboard-financials", query: W, what: "MONEY KPIs: billed, collected, outstanding and expenses over the pinned window - four computed totals, none of them a column." },
      { path: "maintenance-summary", query: W, what: "Counts of maintenance requests by status and by building." },
      { path: "rent-collection", query: `periodMode=custom&${W}`, what: "MONEY: the rent collection report - invoices, the payments allocated to them, and the collected/outstanding totals computed from both." },
      { path: "monthly-income", query: W, what: "MONEY: collected income bucketed by month, computed from payment allocations." },
      { path: "overdue", query: `to=${RM_TO}`, what: "MONEY: what is overdue AS OF the pinned date - invoices and rent schedules past due, with the days overdue computed from `to` rather than from the clock." },
      { path: "outstanding", query: "", what: "MONEY: outstanding balances by lease and by building. Takes no date at all." },
      { path: "occupancy", query: W, what: "Occupancy snapshot and trend: counts and a computed rate." },
      { path: "lease-analytics", query: W, what: "Lease starts, ends and renewals over the window, with rent figures." },
      { path: "expense-analysis", query: W, what: "MONEY: expenses by category and by month - sums in no column." },
      { path: "expenses", query: W, what: "MONEY: the expense register over the window with its total." },
      { path: "occupancy-vacancy", query: "", what: "Every unit with its current lease and tenant, ordered by building name then unit number. Takes no date." },
      { path: "maintenance-costs", query: W, what: "MONEY: expenses in the maintenance categories, with totals." },
      { path: "building-performance", query: W, what: "MONEY: income, expenses and net per building - one row per building the scope admits, so the scope IS the row set." },
    ];

    for (const m of managers) {
      const mine = assignments.filter((a) => id(a.userId) === id(m._id) && live(a)).map((a) => id(a.buildingId));
      const as: Principal = { userMongoId: id(m._id), role: "MANAGER", buildingMongoIds: mine };
      const who = String(m.email);
      const mineSet = new Set(mine);
      const firstBuilding = mine[0];
      const scopeNote = `${who} is assigned ${mine.length} of the company's ${ctx.buildings.length} buildings`;

      for (const s of scoped) {
        const q = s.query ? `?${s.query}` : "";
        out.push({
          route: `${R}/${s.path}`,
          name: `manager ${who}: ${s.path}`,
          template: `${R}/${s.path}${q}`,
          reason: `${s.what} ${scopeNote}; the report is narrowed to them by managerReportScope.`,
          as,
        });
        if (firstBuilding)
          out.push({
            route: `${R}/${s.path}`,
            name: `manager ${who}: ${s.path}, narrowed to one of his own buildings`,
            template: `${R}/${s.path}?${s.query ? `${s.query}&` : ""}buildingId={Building:${firstBuilding}}`,
            reason: "The admitted half of the building filter: an assigned building narrows the report to itself.",
            as,
          });
        if (unassigned)
          out.push({
            route: `${R}/${s.path}`,
            name: `manager ${who}: ${s.path} REFUSED for a building he is not assigned (${String(unassigned.name)})`,
            template: `${R}/${s.path}?${s.query ? `${s.query}&` : ""}buildingId={Building:${id(unassigned._id)}}`,
            reason: `THE NEGATIVE CONTROL: ${String(unassigned.name)} is assigned to no manager. This handler calls managerReportScope, so the expected answer is the application's own refusal on both sides; a 200 on either would be a scope leak.`,
            as,
          });
      }

      // ---- the period modes of the two dashboard-style reads ---------------------------------
      out.push({
        route: `${R}/dashboard-financials`,
        name: `manager ${who}: dashboard-financials, no period (all time)`,
        template: `${R}/dashboard-financials`,
        reason: "With no period the handler passes no range at all, so the totals are all-time: the largest sums this group computes.",
        as,
      });
      out.push({
        route: `${R}/dashboard-financials`,
        name: `manager ${who}: dashboard-financials, month 2026-10`,
        template: `${R}/dashboard-financials?periodMode=month&month=2026-10`,
        reason: "The billing-month mode: the range is a business month in the company's time zone, which is date arithmetic the database then filters by.",
        as,
      });
      out.push({
        route: `${R}/rent-collection`,
        name: `manager ${who}: rent-collection, month 2026-10`,
        template: `${R}/rent-collection?periodMode=month&month=2026-10`,
        reason: "MONEY: one billing month of the rent collection report.",
        as,
      });
      out.push({
        route: `${R}/rent-collection`,
        name: `manager ${who}: rent-collection, month 2026-10, unpaid only`,
        template: `${R}/rent-collection?periodMode=month&month=2026-10&status=UNPAID`,
        reason: "The status filter on the money report.",
        as,
      });
      out.push({
        route: `${R}/occupancy`,
        name: `manager ${who}: occupancy, quarterly`,
        template: `${R}/occupancy?${W}&granularity=quarterly`,
        reason: "The trend bucketed by quarter rather than by month.",
        as,
      });
      for (const c of categories.slice(0, 2)) {
        out.push({
          route: `${R}/expenses`,
          name: `manager ${who}: expenses in category ${String(c.name)}`,
          template: `${R}/expenses?${W}&categoryId={ExpenseCategory:${id(c._id)}}`,
          reason: "MONEY: the expense register narrowed by a category id, which is a row id that differs between the sides.",
          as,
        });
      }

      // ---- the two tenant reads: NO managerReportScope in either handler ----------------------
      const myTenants = tenants.filter((t) => !t.isDeleted && [...(buildingsOfTenant.get(id(t._id)) ?? [])].some((b) => mineSet.has(b)));
      const notMine = tenants.find((t) => !t.isDeleted && buildingsOfTenant.has(id(t._id)) && ![...(buildingsOfTenant.get(id(t._id)) ?? [])].some((b) => mineSet.has(b)));
      for (const t of myTenants.slice(0, REPORTS_MANAGER_TENANT_CAP)) {
        const tid = id(t._id);
        out.push({
          route: `${R}/tenant-history`,
          name: `manager ${who}: tenant-history of ${String(t.displayName)}`,
          template: `${R}/tenant-history?tenantId={Tenant:${tid}}&${W}`,
          reason: "MONEY: a tenant's billed, paid and outstanding totals, his leases and his 20 most recent payments (`orderBy createdAt desc, take 20` - a paged read with no id tiebreak).",
          as,
        });
        out.push({
          route: `${R}/tenant-statement`,
          name: `manager ${who}: tenant-statement of ${String(t.displayName)}`,
          template: `${R}/tenant-statement?tenantId={Tenant:${tid}}&${W}`,
          reason: "MONEY, AND A RUNNING BALANCE: every invoice and payment of the tenant in date order with the balance after each - money in no column, and its value depends on the ORDER the rows are read in.",
          as,
        });
      }
      if (myTenants[0] && firstBuilding)
        out.push({
          route: `${R}/tenant-history`,
          name: `manager ${who}: tenant-history of ${String(myTenants[0].displayName)}, narrowed to one of his own buildings`,
          template: `${R}/tenant-history?tenantId={Tenant:${id(myTenants[0]._id)}}&${W}&buildingId={Building:${firstBuilding}}`,
          reason: "The building filter on the tenant read.",
          as,
        });
      if (notMine) {
        out.push({
          route: `${R}/tenant-history`,
          name: `manager ${who}: tenant-history of a tenant OUTSIDE his buildings (${String(notMine.displayName)})`,
          template: `${R}/tenant-history?tenantId={Tenant:${id(notMine._id)}}&${W}`,
          reason: "SCOPE PROBE, NOT A NEGATIVE CONTROL: this handler never calls managerReportScope, so nothing in it refuses a tenant whose every lease is in a building the manager is not assigned. Whatever both sides answer is recorded; a 200 with money in it is a finding about the application.",
          as,
        });
        out.push({
          route: `${R}/tenant-statement`,
          name: `manager ${who}: tenant-statement of a tenant OUTSIDE his buildings (${String(notMine.displayName)})`,
          template: `${R}/tenant-statement?tenantId={Tenant:${id(notMine._id)}}&${W}`,
          reason: "SCOPE PROBE, as on tenant-history: the handler takes companyId and tenantId and nothing of the manager's scope.",
          as,
        });
      }
      if (myTenants[0] && unassigned)
        out.push({
          route: `${R}/tenant-history`,
          name: `manager ${who}: tenant-history with the unassigned building (${String(unassigned.name)})`,
          template: `${R}/tenant-history?tenantId={Tenant:${id(myTenants[0]._id)}}&${W}&buildingId={Building:${id(unassigned._id)}}`,
          reason: "SCOPE PROBE: the handler checks the building is the company's and never that it is the manager's.",
          as,
        });

      // ---- account-statement: company-scoped, a running balance ------------------------------
      for (const a of accounts.filter((x) => !x.isDeleted)) {
        out.push({
          route: `${R}/account-statement`,
          name: `manager ${who}: account-statement of ${String(a.name)}`,
          template: `${R}/account-statement?accountId={Account:${id(a._id)}}&${W}`,
          reason: "MONEY, AND THE RUNNING BALANCE OF A CASH OR BANK ACCOUNT: opening balance, every transaction with the balance after it, closing balance and the two totals. Ordered `createdAt asc, id asc` - a total order whose TIEBREAK is an id, and ids order differently on the two sides.",
          as,
        });
      }
      if (accounts[0])
        out.push({
          route: `${R}/account-statement`,
          name: `manager ${who}: account-statement of ${String(accounts[0].name)}, September only`,
          template: `${R}/account-statement?accountId={Account:${id(accounts[0]._id)}}&from=2026-09-01&to=2026-09-30`,
          reason: "A window that starts AFTER the account opened, so the opening balance is `balanceAfter` of the LAST prior transaction (`orderBy createdAt desc, id desc, take 1`) - one row chosen by an id tiebreak, and the whole statement's opening figure hangs on it.",
          as,
        });

      // ---- stock-valuation: company-scoped, as-of ---------------------------------------------
      for (const kind of ["SUPPLY", "SHOP_PRODUCT", "ALL"]) {
        out.push({
          route: `${R}/stock-valuation`,
          name: `manager ${who}: stock-valuation ${kind} as of ${RM_TO}`,
          template: `${R}/stock-valuation?asOf=${RM_TO}&kind=${kind}`,
          reason: "MONEY COMPUTED FROM QUANTITIES: stock on hand and its value as of a pinned day, rebuilt from batches, draws and adjustments. The item ids are polymorphic (InventoryItem or SaleProduct by itemKind).",
          as,
        });
      }
      out.push({
        route: `${R}/stock-valuation`,
        name: `manager ${who}: stock-valuation ALL as of 2026-09-30`,
        template: `${R}/stock-valuation?asOf=2026-09-30&kind=ALL`,
        reason: "An as-of date inside the fixture's history, so draws and adjustments after it must be left out by both engines.",
        as,
      });

      // ---- utility-profit: its own month parameters, NO managerReportScope --------------------
      out.push({
        route: `${R}/utility-profit`,
        name: `manager ${who}: utility-profit 2026-07..2026-11`,
        template: `${R}/utility-profit?fromMonth=2026-07&toMonth=2026-11`,
        reason: "MONEY: bought vs billed, lost, cost, income and profit per building, month and utility - every figure computed.",
        as,
      });
      out.push({
        route: `${R}/utility-profit`,
        name: `manager ${who}: utility-profit, water only`,
        template: `${R}/utility-profit?fromMonth=2026-07&toMonth=2026-11&utilityType=WATER`,
        reason: "The utility filter.",
        as,
      });
      if (firstBuilding)
        out.push({
          route: `${R}/utility-profit`,
          name: `manager ${who}: utility-profit, narrowed to one of his own buildings`,
          template: `${R}/utility-profit?fromMonth=2026-07&toMonth=2026-11&buildingId={Building:${firstBuilding}}`,
          reason: "The building filter.",
          as,
        });
      if (unassigned)
        out.push({
          route: `${R}/utility-profit`,
          name: `manager ${who}: utility-profit with the unassigned building (${String(unassigned.name)})`,
          template: `${R}/utility-profit?fromMonth=2026-07&toMonth=2026-11&buildingId={Building:${id(unassigned._id)}}`,
          reason: "SCOPE PROBE: the handler checks the building is the company's and never that it is the manager's.",
          as,
        });

      // ---- the five communication reports: NO managerReportScope ------------------------------
      const comm: Array<{ path: string; query: string; what: string }> = [
        { path: "communication/sms-delivery", query: W, what: "SMS counts by status and by day." },
        { path: "communication/sms-failed", query: `${W}&page=1&limit=25`, what: "The failed-SMS list: `orderBy createdAt desc` with skip/take and no id tiebreak." },
        { path: "communication/sms-by-building", query: W, what: "SMS counts grouped by building." },
        { path: "communication/rent-reminder-effectiveness", query: `${W}&windowDays=7`, what: "Reminders that were followed by a payment: it looks payments up BY the reminders' relatedId, a polymorphic row id." },
        { path: "communication/sms-export", query: W, what: "THE ONE ROUTE OF THE GROUP THAT IS NOT JSON: a CSV of every SMS in the window, paged by an id cursor." },
      ];
      for (const c of comm) {
        out.push({
          route: `${R}/${c.path}`,
          name: `manager ${who}: ${c.path}`,
          template: `${R}/${c.path}?${c.query}`,
          reason: `${c.what} The live source holds ONE SmsMessage and ONE OutboundMessage, so this compares a real but very small answer.`,
          as,
        });
        if (unassigned)
          out.push({
            route: `${R}/${c.path}`,
            name: `manager ${who}: ${c.path} with the unassigned building (${String(unassigned.name)})`,
            template: `${R}/${c.path}?${c.query}&buildingId={Building:${id(unassigned._id)}}`,
            reason: "SCOPE PROBE: the communication handlers check the building is the company's and never that it is the manager's.",
            as,
          });
      }
    }
    return out;
  },
};

export const LANES: Record<string, Lane> = {
  m1c,
  "m2-core-manager": m2CoreManager,
  "m2-financial-manager": m2FinancialManager,
  "m2-reports-manager": m2ReportsManager,
};

export function laneOrDie(name: string): Lane {
  const lane = LANES[name];
  if (!lane) throw new Error(`unknown comparator lane ${JSON.stringify(name)}; the lanes are ${Object.keys(LANES).join(", ")}`);
  return lane;
}
