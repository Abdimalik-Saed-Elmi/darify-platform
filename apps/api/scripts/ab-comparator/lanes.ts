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
import { m2Leases } from "./lane-m2-leases";
import { m2TenancyPeople } from "./lane-m2-tenancy-people";
import { m2UtilityBilling } from "./lane-m2-utility-billing";
import { m2OwnerTenantFinancials } from "./lane-m2-owner-tenant-financials";
import { m2GlobalPlatform } from "./lane-m2-global-platform";
import { m2MessagingWebhooks } from "./lane-m2-messaging-webhooks";
import { m2MaintenanceSuppliers } from "./lane-m2-maintenance-suppliers";
import { m2AuthAudit } from "./lane-m2-auth-audit";
import { m2Accounting } from "./lane-m2-accounting";
import { m2CoreAdmin } from "./lane-m2-core-admin";
import { m2FinancialAdmin } from "./lane-m2-financial-admin";
import { m2FinancialManager } from "./lane-m2-financial-manager";
import { m2AdminReports } from "./lane-m2-admin-reports";
import { m2ReportsManager } from "./lane-m2-reports-manager";
import { m2HrmBranches } from "./lane-m2-hrm-branches";
import { m2Pos } from "./lane-m2-pos";
// Ticket 66 follow-up: sms-by-building is OWNER-RULED (#32 (a), scripts/owner-ruled-differences.json), so it is no longer parked. The parking mechanism (park-routes-port66.ts, lane-mounts routerParking) was deleted on PR #48 review: nothing parks a route now; recover it from git history if one is parked again.
import { SETTINGS_RULES } from "./rules-m2-settings";
import { m2Associations } from "./lane-m2-associations";
import { INVENTORY_RULES, INVENTORY_MONEY_POINTERS } from "./rules-m2-inventory";
import { splitHalf } from "./lane-split";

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
  /**
   * #121: set on a HALF of a split lane (lane-split.ts) - the lane it was split from, which half it is,
   * and the routes it owns. run.ts sets aside the declarations of the routes it does not own.
   */
  split?: { from: string; half: "module" | "rest"; owns: (route: string) => boolean };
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
    // Ticket 73: read unconditionally by manager/units/:unitId/assignment (Phase 0 step 9,
    // ADR-005). Here so the starting point PROVES the 48 profiles land equal on both sides.
    "RentalProfile",
  ],
  // Phase 0's own tables carry a `@@map`, so their collection name is not their model name.
  mongoCollections: {
    PmBuildingAttachment: "pm_building_attachments",
    RentalUnit: "pm_rental_units",
    RentalProfile: "pm_rental_profiles",
  },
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
          reason: "MONEY ON A READ ROUTE: OwnerLedgerTransaction.amount is ruled MONEY and is compared exactly, with no epsilon. A manager is shown the entries of his buildings, without runningBalance, for an owner with a unit in one of them; any other owner is 403 on both sides.",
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
// m2-inventory - THE 18 READ ROUTES OF admin/inventory AND manager/inventory.
//
// One router (Inventory.Routes.ts) mounted under two scopes. Every path parameter is taken from the
// MongoDB side's OWN rows: every InventoryCategory and every InventoryItem the fixture holds, each
// asked about through the admin AND through every manager. The managers are the fixture's own, each
// carrying the Buildings his own active StaffAssignments give him, so `requireManagerScope` admits
// the request on its real terms rather than an empty one. Inventory reads are company-scoped, so
// the manager's answer is expected to equal the admin's; it is asked anyway, because the scope
// middleware sits in front of it and a scope that resolved differently would show here.
// =============================================================================================
const m2Inventory: Lane = {
  name: "m2-inventory",
  fixtureModels: [
    "Company",
    "User",
    "UnitType",
    "Building",
    "Unit",
    "StaffAssignment",
    "MaintenanceRequest",
    "Account",
    "AccountTransaction",
    "OwnerLedgerTransaction",
    "UnitOfMeasure",
    "Supplier",
    "InventoryCategory",
    "InventoryItem",
    "SaleProductCategory",
    "SaleProduct",
    "StockBatch",
    "InventoryUsage",
    "InventoryStockReceipt",
    "StockAdjustment",
    "StockBatchDraw",
  ],
  rules: INVENTORY_RULES,
  moneyPointers: { ...MONEY_POINTERS, ...INVENTORY_MONEY_POINTERS },
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const assignments = await ctx.db.collection("StaffAssignment").find({}).sort({ _id: 1 }).toArray();
    const categories = await ctx.db.collection("InventoryCategory").find({}).sort({ _id: 1 }).toArray();
    const items = await ctx.db.collection("InventoryItem").find({}).sort({ _id: 1 }).toArray();

    const principals: Array<{ prefix: string; who: string; as: Principal }> = [];
    const admin = users.find((u) => u.role === "ADMIN" && !u.isDeleted);
    if (!admin) throw new Error("m2-inventory: the fixture holds no ADMIN user, so the admin routes have no real principal");
    principals.push({ prefix: "/api/v1/admin/inventory", who: `admin ${String(admin.email)}`, as: { userMongoId: id(admin._id), role: "ADMIN" } });
    for (const m of users.filter((u) => u.role === "MANAGER" && !u.isDeleted)) {
      const mine = assignments
        .filter((a) => id(a.userId) === id(m._id) && a.isActive !== false && a.isDeleted !== true)
        .map((a) => id(a.buildingId));
      if (!mine.length) continue;
      principals.push({ prefix: "/api/v1/manager/inventory", who: `manager ${String(m.email)} (${mine.length} building(s))`, as: { userMongoId: id(m._id), role: "MANAGER", buildingMongoIds: mine } });
    }

    for (const { prefix, who, as } of principals) {
      const add = (route: string, name: string, template: string, reason: string) =>
        out.push({ route: `${prefix}${route}`, name: `${who}: ${name}`, template: `${prefix}${template}`, reason, as });

      add("/categories", "categories", "/categories", "The category list: name order, with each category's item count.");
      add("/categories", "categories incl. inactive", "/categories?includeInactive=true", "The same list with the isDeleted/isActive filter switched off.");
      add("/categories", "categories search", "/categories?search=pl", "A case-insensitive `contains` on name: a filter the database translates.");
      for (const c of categories) {
        add("/categories/:categoryId", `category ${String(c.name)}`, `/categories/{InventoryCategory:${id(c._id)}}`, "Every category in the fixture, one request each.");
      }

      add("/items", "items", "/items", "The item list with stock statuses and the summary; ensureStockSetup runs first.");
      add("/items", "items by quantity desc", "/items?sortBy=quantityOnHand&sortOrder=desc", "A database-translated orderBy on a QUANTITY Float.");
      add("/items", "items low stock", "/items?lowStock=true", "The in-memory low-stock filter over the same rows.");
      add("/items", "items paged", "/items?skip=1&take=1", "Paging over the in-memory list.");
      add("/items", "items search", "/items?search=pipe", "A case-insensitive OR of `contains` across name, location and notes.");
      for (const c of categories) {
        add("/items", `items in category ${String(c.name)}`, `/items?categoryId={InventoryCategory:${id(c._id)}}`, "The category filter, with the category id resolved per side.");
      }
      add("/items/low-stock", "low-stock items", "/items/low-stock", "Active items at or below their minimum, with the shortfall.");
      add("/items/export", "export CSV", "/items/export", "The CSV file: compared as its text, byte for byte up to the comparator's 2000-character capture.");
      add("/items/export", "export CSV low stock", "/items/export?lowStock=true", "The CSV with the low-stock filter.");

      for (const it of items) {
        const iid = id(it._id);
        const nm = String(it.name);
        add("/items/:itemId", `item ${nm}`, `/items/{InventoryItem:${iid}}`, "The single-item read, with its suppliers and stock summary.");
        add("/items/:itemId/batches", `batches of ${nm}`, `/items/{InventoryItem:${iid}}/batches`, "MONEY: the item's Stock Batches with their costs, compared exactly.");
        add("/items/:itemId/history", `history of ${nm}`, `/items/{InventoryItem:${iid}}/history`, "The stock movement history, merged and ordered across receipts, usages and adjustments.");
        add("/items/:itemId/usages", `usages of ${nm}`, `/items/{InventoryItem:${iid}}/usages`, "MONEY: usage rows ordered by usedAt desc, with totalCost compared exactly.");
        add("/items/:itemId/usages", `usages of ${nm}, paged`, `/items/{InventoryItem:${iid}}/usages?skip=1&take=1`, "The same read with database skip/take.");
      }
    }
    return out;
  },
};

// =============================================================================================
// m2-settings - THE 15 READ ROUTES OF global/settings AND utility/settings.
//
// TWO PRINCIPALS, each the application's own kind:
//   - global/* is mounted behind authorize(GLOBAL_ADMIN) (routes/global/index.ts and, again,
//     settingsRoutes.ts). The principal is the fixture's OWN GLOBAL_ADMIN user, read from the
//     MongoDB side's User rows - a real platform-level principal, not a role on somebody else.
//   - utility/* is mounted behind checkRole([UTILITY_ADMIN]) and every one of its six handlers then
//     calls resolveUtilityContext, which looks the user up BY ID AND ROLE in the database. DECLARED
//     REDUCTION: the source holds NO user whose role is UTILITY_ADMIN, so no real principal exists.
//     As the m2-core-manager lane does for its utility routes, the principal is the fixture's ADMIN
//     user carrying the UTILITY_ADMIN role: the application's own checkRole admits the request and
//     the handler's own lookup is what answers. What these six routes compare is THE REFUSAL.
//
// Every :id is taken from the MongoDB side's own platform_email_templates rows.
// =============================================================================================
const m2Settings: Lane = {
  name: "m2-settings",
  fixtureModels: ["Company", "User", "UnitType", "Building", "Unit", "Ownership", "PlatformIntegrationSettings", "PlatformEmailTemplate"],
  mongoCollections: { PlatformEmailTemplate: "platform_email_templates" },
  rules: SETTINGS_RULES,
  moneyPointers: MONEY_POINTERS,
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const templates = await ctx.db.collection("platform_email_templates").find({}).sort({ _id: 1 }).toArray();

    const globalAdmin = users.find((u) => u.role === "GLOBAL_ADMIN" && !u.isDeleted);
    if (!globalAdmin) throw new Error("m2-settings: the fixture holds no GLOBAL_ADMIN user, so the global routes have no real principal");
    const gAs: Principal = { userMongoId: id(globalAdmin._id), role: "GLOBAL_ADMIN" };
    const gWho = `global admin ${String(globalAdmin.email)}`;
    const g = (route: string, name: string, template: string, reason: string) =>
      out.push({ route: `/api/v1/global/settings${route}`, name: `${gWho}: ${name}`, template: `/api/v1/global/settings${template}`, reason, as: gAs });

    g("/system", "system settings", "/system", "A constant object built in the handler: no database read. Compared because a route that answers the same with no data behind it must still be seen to.");
    g("/health", "system health", "/health", "Three counts read from the database (Company, User, Ownership where isDeleted=false) beside the PROCESS's uptime, memory and the server clock.");
    g("/export", "system config export", "/export", "A constant object plus exportDate from the server clock, sent as an attachment.");
    g("/integrations/email", "platform email integration", "/integrations/email", "The singleton PlatformIntegrationSettings row through getOrCreatePlatformIntegrationSettings, projected: no secret leaves the handler, only hasApiKey.");
    g("/integrations/sms", "platform SMS integration", "/integrations/sms", "The same singleton row, projected to the SMS fields, with cryptoConfigured read from the process environment.");
    g("/integrations/waafipay", "platform WaafiPay integration", "/integrations/waafipay", "The same singleton row, projected to the WaafiPay fields. This body CAN carry webhookSecret, merchantUid and apiUserId; the fixture's row holds none of them.");
    g("/integrations/whatsapp", "platform WhatsApp integration", "/integrations/whatsapp", "The same singleton row merged with the in-process WhatsApp Web state; the fixture's status is disconnected, so no session is restored.");
    g("/email-templates", "platform email templates", "/email-templates", "THE WRITE-ON-READ: ensureDefaultPlatformEmailTemplates runs first and may rewrite a stored default; then the list ordered by type, isActive desc, createdAt. The order is the answer.");
    g("/email-templates", "platform email templates of type WELCOME", "/email-templates?type=WELCOME", "The same list filtered by type, a filter the database translates.");
    g("/email-templates", "platform email templates of type CREDENTIALS", "/email-templates?type=CREDENTIALS", "The same list filtered by the other type.");
    g("/email-templates", "platform email templates, invalid type", "/email-templates?type=NOT_A_TYPE", "The validation refusal (400), which both sides must answer the same.");
    for (const t of templates) {
      g("/email-templates/:id", `email template ${String(t.name)}`, `/email-templates/{PlatformEmailTemplate:${id(t._id)}}`, "Every platform email template the fixture holds, one request each.");
    }

    const admin = users.find((u) => u.role === "ADMIN" && !u.isDeleted);
    if (!admin) throw new Error("m2-settings: the fixture holds no ADMIN user to carry the utility principal");
    const uAs: Principal = { userMongoId: id(admin._id), role: "UTILITY_ADMIN" };
    const uWho = `utility principal (ADMIN ${String(admin.email)} carrying UTILITY_ADMIN; the source holds no UTILITY_ADMIN user)`;
    const u = (route: string, name: string, reason: string) =>
      out.push({ route: `/api/v1/utility${route}`, name: `${uWho}: ${name}`, template: `/api/v1/utility${route}`, reason, as: uAs });
    const refusal = "resolveUtilityContext answers before any settings table is read: the user is looked up by id AND role UTILITY_ADMIN, and no such row exists. Compares the refusal.";
    u("/settings", "utility settings", refusal);
    u("/settings/email", "utility email settings", refusal);
    u("/settings/sms", "utility SMS settings", refusal);
    u("/settings/whatsapp", "utility WhatsApp settings", refusal);
    u("/settings/pdf", "utility PDF settings", refusal);
    u("/settings/pdf/context", "utility PDF context", refusal);
    return out;
  },
};

/*
 * #121: m2-core-manager, m2-tenancy-people, m2-core-admin and m2-hrm-branches mounted the buildings/core
 * module beside other groups, so each is compared as two halves (lane-split.ts), `-module` and `-rest`,
 * which together are the old lane. The old names are no longer lanes: their harness lanes are split too.
 */
export const LANES: Record<string, Lane> = { m1c, "m2-core-manager-module": splitHalf(m2CoreManager, "module"), "m2-core-manager-rest": splitHalf(m2CoreManager, "rest"), "m2-settings": m2Settings, "m2-associations": m2Associations, "m2-inventory": m2Inventory, "m2-leases": m2Leases, "m2-tenancy-people-module": splitHalf(m2TenancyPeople, "module"), "m2-tenancy-people-rest": splitHalf(m2TenancyPeople, "rest"), "m2-utility-billing": m2UtilityBilling, "m2-owner-tenant-financials": m2OwnerTenantFinancials, "m2-global-platform": m2GlobalPlatform, "m2-messaging-webhooks": m2MessagingWebhooks, "m2-maintenance-suppliers": m2MaintenanceSuppliers, "m2-auth-audit": m2AuthAudit, "m2-accounting": m2Accounting, "m2-core-admin-module": splitHalf(m2CoreAdmin, "module"), "m2-core-admin-rest": splitHalf(m2CoreAdmin, "rest"), "m2-financial-admin": m2FinancialAdmin, "m2-financial-manager": m2FinancialManager, "m2-admin-reports": m2AdminReports, "m2-reports-manager": m2ReportsManager, "m2-hrm-branches-module": splitHalf(m2HrmBranches, "module"), "m2-hrm-branches-rest": splitHalf(m2HrmBranches, "rest"), "m2-pos": m2Pos };

export function laneOrDie(name: string): Lane {
  const lane = LANES[name];
  if (!lane) {
    const halves = Object.values(LANES).filter((l) => l.split?.from === name).map((l) => l.name);
    throw new Error(`unknown comparator lane ${JSON.stringify(name)}${halves.length ? ` - #121 split it into ${halves.join(" and ")}` : ""}; the lanes are ${Object.keys(LANES).join(", ")}`);
  }
  return lane;
}
