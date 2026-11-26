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
import { ACCOUNTING_MONEY_POINTERS, ACCOUNTING_RULES } from "./rules-accounting";
import { HRM_BRANCHES_MONEY_POINTERS, HRM_BRANCHES_RULES } from "./rules-hrm-branches";
import { POS_MONEY_POINTERS, POS_RULES } from "./rules-pos";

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
// m2-accounting - THE DOUBLE-ENTRY SIDE OF THE MONEY LANE.
//
// Three groups, 27 read routes: admin/accounting (17), admin/expenses (5), manager/expenses (5).
//
// WHY THIS LANE IS DIFFERENT FROM EVERY LANE BEFORE IT. The other lanes compare records. This one
// compares ARITHMETIC OVER records: a trial balance, a balance sheet, a profit and loss, a tenant
// receivable aged by bucket. A balance sheet that differs by a cent is a wrong answer that looks
// like a rounding artefact, so:
//
//   1. EVERY REPORT IS ASKED FOR WITH EXPLICIT DATES as well as with none. The handlers default
//      `asOf` / `from` / `to` to TODAY in the Company's time zone (AccountingController's
//      `todayKey`), so a default-parameter request puts a CLOCK in the response. Both sides compute
//      it independently, seconds apart, so it agrees - but a report compared only at today's date
//      is a report compared at one arbitrary point. The explicit-date requests are the comparison;
//      the default-parameter ones exist so the clock path is exercised rather than avoided.
//   2. THE ACCOUNT HISTORY IS ASKED FOR ON ALL 36 LEDGER ACCOUNTS, not a sample. The history is
//      where a journal line reaches a response with its debit and its credit, and the trial balance
//      is the same lines summed: if the two disagree, one of them is wrong, and asking all 36 is
//      what makes that visible.
//   3. ONE JOURNAL ENTRY PER `sourceType` - 19 of the 311 - rather than 19 chosen ones, taken by
//      the FIRST entry of each kind in `_id` order. Every posting path in the product
//      (INVOICE, PAYMENT, OWNER_INVOICE, EXPENSE, STOCK_IN, SUPPLY_USAGE, SHOP_SALE, TRANSFER,
//      PAYROLL_LINE, BULK_UTILITY_BILL, ... ) therefore has one entry's debits and credits compared.
//   4. BOTH MANAGERS ARE IN THE PLAN. Hassan is assigned TWO buildings and Sahra ONE, so a scope
//      filter that behaved differently on PostgreSQL would have to behave differently twice in the
//      same way to hide - and `manager/expenses` is the SAME FIVE HANDLERS as `admin/expenses`
//      behind a different middleware chain, which is why both groups are in one worker.
//
// DECLARED, because an empty answer must be readable as declared rather than as a fault:
//   - `GET /manual-journals` answers over ZERO rows on both sides. The source holds 0 journal
//     entries with `isManual: true` (311 entries, none manual), and the only way to create one is
//     `POST /manual-journals`, which is a WRITE and is not in M2. It is compared, it is identical,
//     and it is identical BECAUSE BOTH SIDES ARE EMPTY. It proves the shape of the empty answer and
//     nothing about manual journals.
//   - The stock subledger that `/settings`, `/system-start/preview` and `/reports/health-check`
//     read answers over zero `StockBatch` rows on both sides: `StockBatch` is a declared reduction
//     of model-set-accounting.json (a polymorphic `itemId` the migration cannot resolve).
// =============================================================================================
const m2Accounting: Lane = {
  name: "m2-accounting",
  fixtureModels: [
    /*
     * The models the comparator RESOLVES IDS THROUGH, not the whole migrated set. It is every model
     * a request template names PLUS every model a `resolve-id` rule names, and the second half is
     * the one that is easy to get wrong: `readIdResolution` builds `byPostgresId` over THIS LIST
     * ONLY, so a rule naming a model that is absent here reports
     * "UNRESOLVED: the PostgreSQL id ... has no legacy_id in the fixture" on every row - a
     * difference about this list rather than about the port. Tenant, Account, JournalLine and
     * MaintenanceRequest are here for exactly that reason and not because a template names them.
     *
     * The 51-table starting point is asserted separately, by scripts/m2/run-accounting.sh, with
     * counts and checksums computed inside PostgreSQL. This list is what run.ts reads back from
     * BOTH databases and requires to be equal before it sends a single request.
     */
    "Company",
    "Building",
    "Unit",
    "User",
    "Tenant",
    "Account",
    "LedgerAccount",
    "JournalEntry",
    "JournalLine",
    "ExpenseCategory",
    "Expense",
    "MaintenanceRequest",
    /*
     * AND THE TEN MODELS `JournalEntry.sourceId` CAN POINT AT, which is the half that cost this
     * lane a run to find. The rule for `/data/lines/[]/source/id` names twelve models and the id
     * still came back as a difference on all 1,352 of its records - not because the rule was wrong
     * but because `readIdResolution` builds its map over THIS LIST, so an Invoice id had no entry
     * and the rule answered "UNRESOLVED: the PostgreSQL id has no legacy_id in the fixture". The
     * message was exactly right and the list was the thing that was wrong. A `resolve-id` rule
     * naming a model absent from here cannot resolve anything.
     */
    "Invoice",
    "FinancialPayment",
    "Lease",
    "OwnerInvoice",
    "OwnerInvoicePayment",
    "OwnerLedgerTransaction",
    "PosSale",
    "BankDeposit",
    "BulkUtilityBill",
    "BulkUtilityBillPayment",
    /*
     * AND Supplier, which the comparator asked for in a second voice. `/data/parties/rows` is
     * sorted by RESOLVED identity, and a ledger account's parties are Tenants, Users (owners) OR
     * SUPPLIERS. With Supplier absent here every supplier row keyed as `UNRESOLVED:<cuid>`, the
     * sort could not align the two sides, and seventeen differences said the suppliers' names,
     * balances and line counts had changed when rows 0 and 1 had merely swapped places.
     */
    "Supplier",
  ],
  rules: ACCOUNTING_RULES,
  moneyPointers: { ...MONEY_POINTERS, ...ACCOUNTING_MONEY_POINTERS },
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const assignments = await ctx.db.collection("StaffAssignment").find({}).sort({ _id: 1 }).toArray();
    const ledgerAccounts = await ctx.db.collection("LedgerAccount").find({}).sort({ _id: 1 }).toArray();
    const journalEntries = await ctx.db.collection("JournalEntry").find({}).sort({ _id: 1 }).toArray();
    const categories = await ctx.db.collection("ExpenseCategory").find({}).sort({ _id: 1 }).toArray();
    const expenses = await ctx.db.collection("Expense").find({}).sort({ _id: 1 }).toArray();

    const A = "/api/v1/admin/accounting";
    const AE = "/api/v1/admin/expenses";
    const ME = "/api/v1/manager/expenses";
    /*
     * THE PERIOD, written down rather than relative to now. The source's activity runs from the
     * Books Start Date (2026-08-01, BooksSettings.booksStartDate) to November, so this window holds
     * every posting: a report over it is a report over all of the books. A window computed from
     * `new Date()` would make the artifact move every day and the comparison unreproducible.
     */
    const FROM = "2026-08-01";
    const TO = "2026-11-30";
    const ASOF = "2026-11-30";

    // ---- admin/accounting: the two settings reads and the two previews --------------------
    out.push({
      route: `${A}/settings`,
      name: "books settings",
      template: `${A}/settings`,
      reason: "BooksSettings plus `getFirstActivity`, which is NINE first-row-by-date reads across Invoice, FinancialPayment, Expense, BulkUtilityBill, SupplierBill, PosSale, StockBatch, OwnerLedgerTransaction and AccountTransaction. Nine `take: 1` queries whose ORDER decides the answer is exactly the shape a database swap moves.",
    });
    out.push({
      route: `${A}/system-start/preview`,
      name: "system start preview, no date",
      template: `${A}/system-start/preview`,
      reason: "The handler's own default path, with `req.query.date` undefined.",
    });
    out.push({
      route: `${A}/system-start/preview`,
      name: `system start preview at ${FROM}`,
      template: `${A}/system-start/preview?date=${FROM}`,
      reason: "What the Books Start Date would bring forward, at the date it actually is: the preview counts and sums the records before it, so it is money arithmetic over a date boundary.",
    });
    out.push({
      route: `${A}/system-start/change-preview`,
      name: "change preview at 2026-09-01",
      template: `${A}/system-start/change-preview?date=2026-09-01`,
      reason: "What MOVING a started date would do - a month later than the real start, so the preview has records on both sides of the boundary to count.",
    });

    // ---- the chart, the pickers, the subledgers ------------------------------------------
    out.push({
      route: `${A}/chart`,
      name: "chart of accounts",
      template: `${A}/chart`,
      reason: "All 36 LedgerAccounts with their balances: the whole double-entry structure in one answer.",
    });
    out.push({
      route: `${A}/ledger-accounts`,
      name: "postable ledger accounts",
      template: `${A}/ledger-accounts`,
      reason: "The picker list - active, postable accounts only, so it also compares the active filter.",
    });
    out.push({
      route: `${A}/tenant-balances`,
      name: "tenant balances",
      template: `${A}/tenant-balances`,
      reason: "Tenant Receivable by charge and Security Deposits received / not yet: a subledger summed from invoices and payments, which is money arithmetic over 93 invoices and 90 payments.",
    });
    out.push({
      route: `${A}/tenant-receivable`,
      name: "tenant receivable per tenant, aged",
      template: `${A}/tenant-receivable`,
      reason: "The same subledger split PER TENANT and AGED into buckets. Aging is arithmetic over dates AND money, and 32 tenants means 32 chances for one of them to differ.",
    });
    out.push({
      route: `${A}/split-problems`,
      name: "payment split problems",
      template: `${A}/split-problems`,
      reason: "Invoices whose payments pay a charge more than it billed: a comparison of two sums per charge, per invoice. An answer that differs here is a different list of money defects.",
    });
    out.push({
      route: `${A}/opening-balances`,
      name: "opening balances",
      template: `${A}/opening-balances`,
      reason: "THE PRE-FILL, AND A GET THAT WRITES: the handler calls `prepareOpeningBalances` and `stockSubledger().openLegacyItems` before it reads. Compared because it is a read route of this group; the writing is asserted by row count in scripts/m2/declared-drift-accounting.json rather than pinned by content.",
    });

    // ---- the four reports, each with explicit dates AND with the handler's own default ----
    for (const [path, name, explicit, why] of [
      [`${A}/reports/balance-sheet`, "balance sheet", `?asOf=${ASOF}`, "Assets = Liabilities + Equity, summed from 1,399 journal lines. A cent of difference here is a wrong balance sheet."],
      [`${A}/reports/trial-balance`, "trial balance", `?asOf=${ASOF}`, "Every account's debit and credit total, and they must equal each other. The one report where a difference of 0.01 on ONE line is both arithmetically fatal and visually invisible."],
      [`${A}/reports/profit-and-loss`, "profit and loss", `?from=${FROM}&to=${TO}`, "Revenue less expense over a period: a sum restricted by a date range, so it compares the range boundary as well as the arithmetic."],
      [`${A}/reports/expenses`, "expenses report", `?from=${FROM}&to=${TO}`, "The expense breakdown by category over the same period, which must agree with the P&L's expense total and with summary-by-category."],
    ] as const) {
      out.push({ route: path, name: `${name}, dates given (${explicit})`, template: `${path}${explicit}`, reason: why });
      out.push({
        route: path,
        name: `${name}, no dates (the handler's own default: TODAY)`,
        template: path,
        reason: "The handler defaults its dates to today in the Company's time zone. Asked for so the clock path is exercised on both sides rather than avoided; both sides compute it independently, seconds apart.",
      });
    }
    out.push({
      route: `${A}/reports/profit-and-loss`,
      name: "profit and loss with the previous period",
      template: `${A}/reports/profit-and-loss?from=${FROM}&to=${TO}&compare=1`,
      reason: "`compare=1` makes the handler compute `previousPeriod(from, to)` and run the whole report twice. Two periods of arithmetic in one answer.",
    });
    out.push({
      route: `${A}/reports/health-check`,
      name: "books health check",
      template: `${A}/reports/health-check`,
      reason: "The books checked against their own records: every subledger reconciled against its control account. It is the one route whose PURPOSE is to find a money discrepancy, so the two sides' answers must agree on there being none - and it is a GET THAT WRITES (`openLegacyItems`).",
    });

    // ---- the expenses report, FILTERED BY BUILDING -----------------------------------------
    // The one request in this plan written to make a specific defect visible rather than to
    // exercise a path: the handler validates `buildingId` with /^[a-f0-9]{24}$/i, which is the
    // shape of a MongoDB ObjectId and NOT the shape of a cuid(). See the lane's declaration file.
    for (const b of ctx.buildings) {
      out.push({
        route: `${A}/reports/expenses`,
        name: `expenses report filtered to building ${String(b.name)}`,
        template: `${A}/reports/expenses?from=${FROM}&to=${TO}&buildingId={Building:${id(b._id)}}`,
        reason: "The breakdown restricted to one building. The handler accepts `buildingId` ONLY when it matches /^[a-f0-9]{24}$/i - a hard-coded ObjectId shape - and silently treats anything else as 'no filter'. A cuid() does not match it, so this request asks the two sides the same question and one of them answers about the whole company.",
      });
    }

    // ---- the account history, on EVERY ledger account --------------------------------------
    for (const a of ledgerAccounts) {
      out.push({
        route: `${A}/ledger-accounts/:ledgerAccountId/history`,
        name: `history of ${String(a.name)}${a.code ? ` (${String(a.code)})` : ""} ${id(a._id).slice(-6)}`,
        template: `${A}/ledger-accounts/{LedgerAccount:${id(a._id)}}/history?from=${FROM}&to=${TO}`,
        reason: "Every journal line that touched this account in the period, with its debit, its credit and the running balance. The trial balance is these same lines summed, so the two reads cross-check each other.",
      });
    }

    // ---- one journal entry per sourceType --------------------------------------------------
    const seenSource = new Set<string>();
    for (const j of journalEntries) {
      const kind = String(j.sourceType ?? "(none)");
      if (seenSource.has(kind)) continue;
      seenSource.add(kind);
      out.push({
        route: `${A}/journal-entries/:entryId`,
        name: `journal entry, first of sourceType ${kind}`,
        template: `${A}/journal-entries/{JournalEntry:${id(j._id)}}`,
        reason: `The entry and all its lines for one posting path (${kind}). One per sourceType, taken as the first in _id order, so every way the product posts money has an entry compared.`,
      });
    }

    // ---- the manual journals list, and its paging ------------------------------------------
    out.push({
      route: `${A}/manual-journals`,
      name: "manual journals, default paging",
      template: `${A}/manual-journals`,
      reason: "DECLARED EMPTY ON BOTH SIDES: the source holds no JournalEntry with isManual: true, and the only way to make one is a WRITE. Compared so the empty answer's shape is compared, and reported as identical-because-empty rather than counted as a pass.",
    });
    out.push({
      route: `${A}/manual-journals`,
      name: "manual journals, skip=0 take=2",
      template: `${A}/manual-journals?skip=0&take=2`,
      reason: "`skip`/`take` are translated by the database, which is exactly the kind of thing that moves in a swap - even over zero rows, where `total` and `pages` are still computed.",
    });

    // ---- admin/expenses and manager/expenses: THE SAME FIVE HANDLERS -----------------------
    const managers = users.filter((u) => u.role === "MANAGER" && !u.isDeleted);
    type Portal = { prefix: string; label: string; as?: Principal };
    const portals: Portal[] = [{ prefix: AE, label: "admin" }];
    for (const m of managers) {
      const mine = assignments
        .filter((a) => a.userId && id(a.userId) === id(m._id) && a.isActive !== false)
        .map((a) => id(a.buildingId));
      portals.push({
        prefix: ME,
        label: `manager ${String(m.email).split("@")[0]} (${mine.length} building${mine.length === 1 ? "" : "s"})`,
        as: { userMongoId: id(m._id), role: "MANAGER", buildingMongoIds: mine },
      });
    }

    for (const p of portals) {
      const scope = p.as ? ` Scoped by this manager's own StaffAssignments, resolved per side.` : "";
      out.push({
        route: `${p.prefix}`,
        name: `${p.label}: expenses, default paging`,
        template: p.prefix,
        reason: `The expense list, ordered createdAt desc and paged. 20 expenses with only FIVE DISTINCT createdAt values, so the order is NOT TOTAL and the tie-breaking is the database's choice - which is the finding this request exists to expose.${scope}`,
        ...(p.as ? { as: p.as } : {}),
      });
      out.push({
        route: `${p.prefix}`,
        name: `${p.label}: expenses, skip=0 take=5`,
        template: `${p.prefix}?skip=0&take=5`,
        reason: `Page 1 of a NON-TOTALLY-ORDERED paged list. With five distinct createdAt values over 20 rows, which five rows are "page 1" is decided by the database, not by the query.${scope}`,
        ...(p.as ? { as: p.as } : {}),
      });
      out.push({
        route: `${p.prefix}`,
        name: `${p.label}: expenses, skip=5 take=5`,
        template: `${p.prefix}?skip=5&take=5`,
        reason: `Page 2 of the same list, which is where a non-total order stops being cosmetic: a row can appear on both pages or on neither.${scope}`,
        ...(p.as ? { as: p.as } : {}),
      });
      out.push({
        route: `${p.prefix}`,
        name: `${p.label}: expenses, includeCancelled=true`,
        template: `${p.prefix}?includeCancelled=true`,
        reason: `The cancelled branch of the where clause. The source holds ZERO cancelled expenses, so this compares the same 20 rows through a different filter and proves the filter rather than the data.${scope}`,
        ...(p.as ? { as: p.as } : {}),
      });
      out.push({
        route: `${p.prefix}`,
        name: `${p.label}: expenses, status=CANCELLED`,
        template: `${p.prefix}?status=CANCELLED`,
        reason: `DECLARED EMPTY ON BOTH SIDES: the handler's cancelledAt-is-not-null branch over zero cancelled expenses. Compared for the shape of the empty answer.${scope}`,
        ...(p.as ? { as: p.as } : {}),
      });
      for (const b of ctx.buildings) {
        out.push({
          route: `${p.prefix}`,
          name: `${p.label}: expenses of building ${String(b.name)}`,
          template: `${p.prefix}?branchId={Building:${id(b._id)}}`,
          reason: `The list filtered to one building. On the manager portal this goes through \`managerBuildingIdFilter\`, which REFUSES a building outside his assignments - so the same four requests are four answers for the admin, two allowed and two refused for Hassan, and one allowed and three refused for Sahra.${scope}`,
          ...(p.as ? { as: p.as } : {}),
        });
      }
      for (const c of categories) {
        out.push({
          route: `${p.prefix}`,
          name: `${p.label}: expenses of category ${String(c.name)}`,
          template: `${p.prefix}?categoryId={ExpenseCategory:${id(c._id)}}`,
          reason: `The list filtered to one category, for all six categories, so the breakdown in summary-by-category can be cross-checked against the lists it is a summary of.${scope}`,
          ...(p.as ? { as: p.as } : {}),
        });
      }
      out.push({
        route: `${p.prefix}/summary-by-category`,
        name: `${p.label}: expense summary by category`,
        template: `${p.prefix}/summary-by-category`,
        reason: `A groupBy with _sum over money, which is a DATABASE-SIDE aggregation rather than a sum in JavaScript - the thing most likely to differ between two engines.${scope}`,
        ...(p.as ? { as: p.as } : {}),
      });
      out.push({
        route: `${p.prefix}/categories`,
        name: `${p.label}: expense categories`,
        template: `${p.prefix}/categories`,
        reason: `All six categories with their expense counts, ordered by name.${scope}`,
        ...(p.as ? { as: p.as } : {}),
      });
      for (const c of categories) {
        out.push({
          route: `${p.prefix}/categories/:categoryId`,
          name: `${p.label}: category ${String(c.name)}`,
          template: `${p.prefix}/categories/{ExpenseCategory:${id(c._id)}}`,
          reason: `The single-record read, for every category rather than one.${scope}`,
          ...(p.as ? { as: p.as } : {}),
        });
      }
      for (const e of expenses) {
        out.push({
          route: `${p.prefix}/:expenseId`,
          name: `${p.label}: expense ${String(e.title)} ${id(e._id).slice(-6)}`,
          template: `${p.prefix}/{Expense:${id(e._id)}}`,
          reason: `Every expense in the fixture, one request each: the single-record read with its category, building, unit and owner-charge state.${scope}`,
          ...(p.as ? { as: p.as } : {}),
        });
      }
    }

    return out;
  },
};

// =============================================================================================
// m2-hrm-branches - PAYROLL, AND THE LEGACY /branches ALIAS OF THE BUILDING AGGREGATE.
//
// Two groups, 28 read routes: admin/hrm (17), admin/branches (11).
//
// HRM IS MONEY. A payslip is basic + allowances - deductions - advance recovery = net, and every
// one of those is a ruled MONEY Float, twice over (PayrollLine and its Payslip snapshot), plus a
// Json breakdown that carries amounts AND an Allowance id inside a Json value.
//
// THE PLAN IS EVERY ROW, NOT A SAMPLE: the source holds 5 employees, 5 salary structures,
// 1 allowance, 1 advance, 3 payrolls, 15 lines and 15 payslips, and each one is asked for by id.
//
// DECLARED, because an empty answer must be readable as declared rather than as a fault:
//   - The source holds ZERO Designation and ZERO Deduction documents, and the only way to make one
//     is a WRITE, which is not in M2. So `GET /designations` and `GET /deductions` answer over zero
//     rows on both sides (identical BECAUSE EMPTY), and `GET /designations/:id` and
//     `GET /deductions/:id` can only be reached with an id that is not a Designation / Deduction -
//     so they compare THE REFUSAL (a matched error) and nothing about a record.
//   - Every `:id` route is ALSO asked with a wrong-kind id (a real id of another model, resolved per
//     side so it is well-formed on both), so the not-found branch is compared on every route and
//     not only on the two that have nothing else.
//
// ORDER, MEASURED ON THE SOURCE RATHER THAN ASSUMED (26 November). Not one list read of these 28
// carries an id tiebreak (find-id-ordered-reads.mjs: 0 primary, 0 tiebreak), so every orderBy
// here is total only if its key happens to be unique in the data:
//     salary-structures   effectiveFrom desc      5 rows, 1 distinct value   NOT TOTAL -> narrowed
//     staff               fullName asc            5 rows, 5 distinct         total on this data
//     payslips            createdAt desc          15 rows, 15 distinct       total on this data
//     payrolls            year desc, month desc   3 rows, 3 distinct         total on this data
//     branch users        createdAt desc          14 users, 14 distinct      total on this data
//     branches (PAGED)    createdAt desc          4 rows, 4 distinct         total on this data
//     allowances, advances                        1 row each                 trivially total
// Under the owner's ruling the ONE list whose ORDER BY does not order it (salary-structures) is
// narrowed to membership in rules-hrm-branches.ts. The others are compared IN ORDER, because on
// this data their order is determined - and each is one equal key away from not being. The
// branches list is the one that also PAGES (skip/take) with no id tiebreak.
// =============================================================================================
const m2HrmBranches: Lane = {
  name: "m2-hrm-branches",
  fixtureModels: [
    // Every model a template names, plus every model a `resolve-id` rule names (readIdResolution
    // builds its map over THIS list only - the accounting lane's hard-won note above).
    "Company",
    "Building",
    "Unit",
    "UnitType",
    "User",
    "Account",
    "Tenant",
    "Lease",
    "MaintenanceRequest",
    "StaffAssignment",
    "Facility",
    // Named by a resolve-id rule (/data/documents/[]/id on the single-branch read), not by a template.
    "Document",
    "Designation",
    "Allowance",
    "Deduction",
    "Employee",
    "SalaryStructure",
    "SalaryStructureAllowance",
    "SalaryStructureDeduction",
    "Payroll",
    "PayrollLine",
    "SalaryAdvance",
    "Payslip",
  ],
  rules: HRM_BRANCHES_RULES,
  moneyPointers: { ...MONEY_POINTERS, ...HRM_BRANCHES_MONEY_POINTERS },
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const col = (name: string) => ctx.db.collection(name).find({}).sort({ _id: 1 }).toArray();
    const employees = await col("Employee");
    const allowances = await col("Allowance");
    const deductions = await col("Deduction");
    const designations = await col("Designation");
    const structures = await col("SalaryStructure");
    const advances = await col("SalaryAdvance");
    const payrolls = await col("Payroll");
    const lines = await col("PayrollLine");
    const payslips = await col("Payslip");
    const maintenance = await col("MaintenanceRequest");
    const assignments = await col("StaffAssignment");
    const users = await col("User");

    const H = "/api/v1/admin/hrm";
    const B = "/api/v1/admin/branches";
    const tail = (v: unknown) => id(v).slice(-6);
    // A real, well-formed id that is NOT of the kind the route wants: the Company's own.
    const WRONG = `{Company:${id(ctx.companies[0]._id)}}`;
    const wrongWhy =
      "THE NOT-FOUND BRANCH: a real id of the wrong kind (the Company's), resolved per side so it is well-formed on both. Compares the refusal, and says nothing about a record.";

    // ---- the five catalogue lists, each with and without inactive rows ---------------------
    const catalogues: Array<[string, string, Array<Record<string, unknown>>, string, string, string]> = [
      ["designations", "designation", designations, "Designation", ":designationId", "Job titles. ZERO rows in the source: identical-because-empty, declared."],
      ["allowances", "allowance", allowances, "Allowance", ":allowanceId", "MONEY: Allowance.amount is a ruled MONEY Float, and it is what a payslip's allowance total is computed FROM."],
      ["deductions", "deduction", deductions, "Deduction", ":deductionId", "MONEY: Deduction.amount. ZERO rows in the source: identical-because-empty, declared."],
      ["salary-structures", "salary structure", structures, "SalaryStructure", ":structureId", "MONEY: basicSalary and grossSalary, with the structure's allowances and deductions joined through two join tables."],
      ["staff", "employee", employees, "Employee", ":employeeId", "The staff register: Employee joined to its User, Designation and current SalaryStructure."],
    ];
    for (const [seg, label, rows, model, param, why] of catalogues) {
      out.push({ route: `${H}/${seg}`, name: `${label}s, active only`, template: `${H}/${seg}`, reason: `${why} The default where clause (isActive: true).` });
      out.push({ route: `${H}/${seg}`, name: `${label}s, includeInactive=true`, template: `${H}/${seg}?includeInactive=true`, reason: "The other branch of the where clause." });
      for (const r of rows) {
        out.push({ route: `${H}/${seg}/${param}`, name: `${label} ${tail(r._id)}`, template: `${H}/${seg}/{${model}:${id(r._id)}}`, reason: `Every ${label} in the fixture, one request each.` });
      }
      out.push({ route: `${H}/${seg}/${param}`, name: `${label} that does not exist`, template: `${H}/${seg}/${WRONG}`, reason: wrongWhy });
    }

    // ---- advances --------------------------------------------------------------------------
    out.push({ route: `${H}/advances`, name: "salary advances", template: `${H}/advances`, reason: "MONEY: amount, remainingBalance, recoveredAmount - and recoveredByPayrollLineId, an opaque id with no relation behind it." });
    for (const a of advances) out.push({ route: `${H}/advances/:advanceId`, name: `advance ${tail(a._id)}`, template: `${H}/advances/{SalaryAdvance:${id(a._id)}}`, reason: "Every advance in the fixture." });
    out.push({ route: `${H}/advances/:advanceId`, name: "advance that does not exist", template: `${H}/advances/${WRONG}`, reason: wrongWhy });

    // ---- payrolls, every line, every payslip -----------------------------------------------
    out.push({ route: `${H}/payrolls`, name: "payroll runs", template: `${H}/payrolls`, reason: "The three payroll runs, ordered year desc then month desc, each with its line count and totals." });
    for (const p of payrolls) {
      const label = `${String(p.year)}-${String(p.month).padStart(2, "0")}`;
      out.push({ route: `${H}/payrolls/:payrollId`, name: `payroll ${label}`, template: `${H}/payrolls/{Payroll:${id(p._id)}}`, reason: "MONEY IN NO COLUMN: the run with all its lines, and whatever period totals the handler sums from them." });
      out.push({ route: `${H}/payslips`, name: `payslips of payroll ${label}`, template: `${H}/payslips?payrollId={Payroll:${id(p._id)}}`, reason: "The payslip list filtered by run: a filter on a relation-backed id." });
    }
    out.push({ route: `${H}/payrolls/:payrollId`, name: "payroll that does not exist", template: `${H}/payrolls/${WRONG}`, reason: wrongWhy });
    for (const l of lines) {
      out.push({ route: `${H}/payrolls/:payrollId/lines/:lineId`, name: `payroll line ${tail(l._id)}`, template: `${H}/payrolls/{Payroll:${id(l.payrollId)}}/lines/{PayrollLine:${id(l._id)}}`, reason: "MONEY: six ruled MONEY Floats and two Json breakdowns per line, for every one of the 15 lines." });
    }
    if (payrolls.length && lines.length) {
      const other = payrolls.find((p) => id(p._id) !== id(lines[0].payrollId)) ?? payrolls[0];
      out.push({ route: `${H}/payrolls/:payrollId/lines/:lineId`, name: "payroll line asked for under the WRONG payroll", template: `${H}/payrolls/{Payroll:${id(other._id)}}/lines/{PayrollLine:${id(lines[0]._id)}}`, reason: "A real line under a real payroll that is not its own: compares the parent check, which is a second id in the where clause." });
    }
    out.push({ route: `${H}/payslips`, name: "payslips, no filter", template: `${H}/payslips`, reason: "All 15 payslips, ordered createdAt desc with no id tiebreak: 15 distinct createdAt values on this data, so the order is determined and is compared." });
    for (const e of employees) {
      out.push({ route: `${H}/payslips`, name: `payslips of employee ${String(e.employeeCode ?? tail(e._id))}`, template: `${H}/payslips?employeeId={Employee:${id(e._id)}}`, reason: "The payslip list filtered by employee." });
    }
    for (const s of payslips) out.push({ route: `${H}/payslips/:payslipId`, name: `payslip ${tail(s._id)}`, template: `${H}/payslips/{Payslip:${id(s._id)}}`, reason: "MONEY: the payslip SNAPSHOT of its line - the same six totals stored a second time, so a migration that moved one copy and not the other shows here." });
    out.push({ route: `${H}/payslips/:payslipId`, name: "payslip that does not exist", template: `${H}/payslips/${WRONG}`, reason: wrongWhy });

    // ---- admin/branches: the building aggregate under its legacy alias ---------------------
    out.push({ route: B, name: "branches, default paging", template: B, reason: "The list read on the aggregate's root, reached through the legacy alias." });
    out.push({ route: B, name: "branches, page 1 limit 2", template: `${B}?page=1&limit=2`, reason: "The same read paged: skip/take are translated by the database." });
    for (const b of ctx.buildings) {
      const bid = id(b._id);
      const bname = String(b.name);
      const t = `${B}/{Building:${bid}}`;
      out.push({ route: `${B}/:branchId`, name: `branch ${bname}`, template: t, reason: "The single-record read, for every building." });
      out.push({ route: `${B}/:branchId/report`, name: `report of ${bname}`, template: `${t}/report`, reason: "MONEY IN NO COLUMN: the building report aggregates leases, invoices and payments into totals." });
      out.push({ route: `${B}/:branchId/reports`, name: `reports of ${bname}`, template: `${t}/reports`, reason: "The SAME handler mounted on a router whose param is `branchId`, where the handler reads `req.params.buildingId`. Asked for every building so that, if the alias answers about a building other than the one named, four requests show it." });
      out.push({ route: `${B}/:branchId/reports/summary`, name: `reports summary of ${bname}`, template: `${t}/reports/summary`, reason: "As /reports: the same handler at a second path." });
      out.push({ route: `${B}/:branchId/units`, name: `units of ${bname}`, template: `${t}/units`, reason: "The leaf list under a building, ordered by floorNumber then unitNumber." });
      out.push({ route: `${B}/:branchId/maintenance-requests`, name: `maintenance requests of ${bname}`, template: `${t}/maintenance-requests`, reason: "The building's maintenance list, joining Unit and User." });
      out.push({ route: `${B}/:branchId/users`, name: `users of ${bname}`, template: `${t}/users`, reason: "Users with an active StaffAssignment on this building: a `some` filter through a relation, ordered createdAt desc." });
      for (const mr of maintenance.filter((r) => r.buildingId && id(r.buildingId) === bid)) {
        out.push({ route: `${B}/:branchId/maintenance-requests/:maintenanceId`, name: `maintenance ${tail(mr._id)} of ${bname}`, template: `${t}/maintenance-requests/{MaintenanceRequest:${id(mr._id)}}`, reason: "Every maintenance request, under its own building." });
      }
      for (const u of ctx.units.filter((x) => x.buildingId && id(x.buildingId) === bid)) {
        out.push({ route: `${B}/:branchId/units/:unitId`, name: `unit ${String(u.unitNumber)} of ${bname}`, template: `${t}/units/{Unit:${id(u._id)}}`, reason: "Every unit, one request each." });
      }
      const staff = assignments.filter((a) => a.buildingId && id(a.buildingId) === bid && a.isActive !== false && a.isDeleted !== true);
      for (const a of staff) {
        out.push({ route: `${B}/:branchId/users/:userId`, name: `user ${tail(a.userId)} of ${bname}`, template: `${t}/users/{User:${id(a.userId)}}`, reason: "Every user assigned to the building, read through the assignment filter." });
      }
      // A real user who is NOT assigned to this building: the scope refusal.
      const outsider = users.find((u) => !staff.some((a) => id(a.userId) === id(u._id)));
      if (outsider) {
        out.push({ route: `${B}/:branchId/users/:userId`, name: `user ${tail(outsider._id)} NOT assigned to ${bname}`, template: `${t}/users/{User:${id(outsider._id)}}`, reason: "A real user with no assignment on this building: compares the scope refusal, on every building including the ones with no staff at all." });
      }
    }
    out.push({ route: `${B}/:branchId`, name: "branch that does not exist", template: `${B}/${WRONG}`, reason: wrongWhy });
    out.push({ route: `${B}/:branchId/users`, name: "users of a branch that does not exist", template: `${B}/${WRONG}/users`, reason: wrongWhy });

    return out;
  },
};

// =============================================================================================
// m2-pos - THE SHOP: SALES, LINES, SHOP-ACCOUNT PAYMENTS, VOIDS AND STOCK BATCHES.
//
// Two groups, 22 read routes: admin/pos (11) and manager/pos (11) - ONE Pos.Routes.ts instance
// under two middleware chains, so the eleven handlers are identical and only the chain differs.
//
// THE PLAN IS EVERY ROW of the shop's own records: every sale (10, one VOIDED), every product (4),
// every tenant who has a sale or a shop-account payment, each asked for by id; plus, on every :id
// route, a real id of the WRONG kind (the Company's) so the refusal is compared too.
//
// The manager half is asked as the FIRST manager only: no POS handler reads req.user.buildingIds
// (measured: 0 mentions in controller/admin/pos), so a second manager would repeat the first.
//
// The money pointers and the order narrowing are in rules-pos.ts, generated from this lane's own
// runs.
// =============================================================================================
const m2Pos: Lane = {
  name: "m2-pos",
  fixtureModels: [
    "Company", "Building", "Unit", "User", "Account", "AccountTransaction", "PaymentMethod", "Tenant", "Lease", "LeaseTenant", "Supplier",
    "StaffAssignment", "UnitOfMeasure", "SaleProductCategory", "SaleProduct", "StockBatch", "PosSale", "PosSaleLineItem",
    "PosTenantPayment", "StockAdjustment", "StockBatchDraw", "SaleProductStockReceipt", "InventoryItem", "InventoryUsage",
  ],
  rules: POS_RULES,
  moneyPointers: { ...POS_MONEY_POINTERS },
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const col = (name: string) => ctx.db.collection(name).find({}).sort({ _id: 1 }).toArray();
    const sales = await col("PosSale");
    const payments = await col("PosTenantPayment");
    const products = await col("SaleProduct");
    const categories = await col("SaleProductCategory");
    const tenants = await col("Tenant");
    const users = await col("User");
    const assignments = await col("StaffAssignment");
    const tail = (v: unknown) => id(v).slice(-6);
    const WRONG = "{Company:" + id(ctx.companies[0]._id) + "}";
    const wrongWhy = "THE NOT-FOUND BRANCH: a real id of the wrong kind (the Company's), resolved per side. Compares the refusal, and says nothing about a record.";

    const shopTenantIds = [...new Set([...sales.map((s) => id(s.tenantId)), ...payments.map((p) => id(p.tenantId))])].sort();
    const otherTenant = tenants.find((t) => !shopTenantIds.includes(id(t._id)));

    const manager = users.find((u) => u.role === "MANAGER" && !u.isDeleted);
    const principals: Array<{ base: string; who: string; as?: Principal }> = [{ base: "/api/v1/admin/pos", who: "admin" }];
    if (manager) {
      const mine = assignments
        .filter((a) => id(a.userId) === id(manager._id) && a.isActive !== false && a.isDeleted !== true)
        .map((a) => id(a.buildingId));
      principals.push({ base: "/api/v1/manager/pos", who: "manager " + String(manager.email), as: { userMongoId: id(manager._id), role: "MANAGER", buildingMongoIds: mine } });
    }

    for (const { base: P, who, as } of principals) {
      const push = (route: string, name: string, template: string, reason: string) =>
        out.push({ route: P + route, name: who + ": " + name, template: P + template, reason, ...(as ? { as } : {}) });

      // ---- the till ------------------------------------------------------------------------
      push("/catalog", "catalog", "/catalog", "The till's catalogue: categories with their active products. MONEY: sellingPrice. STOCK: quantityOnHand.");
      if (categories[0]) push("/catalog", "catalog of one category", "/catalog?categoryId={SaleProductCategory:" + id(categories[0]._id) + "}", "The catalogue narrowed by a relation-backed id.");
      for (const t of shopTenantIds) push("/tenant-units/:tenantId", "units of tenant " + tail(t), "/tenant-units/{Tenant:" + t + "}", "The units a shop tenant can be rung up on: LeaseTenant -> Lease -> Unit.");
      if (otherTenant) push("/tenant-units/:tenantId", "units of a tenant with no shop record " + tail(otherTenant._id), "/tenant-units/{Tenant:" + id(otherTenant._id) + "}", "A tenant the shop has never sold to.");
      push("/tenant-units/:tenantId", "units of a tenant that does not exist", "/tenant-units/" + WRONG, wrongWhy);

      // ---- sales ---------------------------------------------------------------------------
      push("/sales", "sales, default", "/sales", "MONEY: grandTotal, subtotal, discountAmount, amountPaid, amountOwed and every line's unitPrice and lineTotal. PAGED (skip/take), ordered soldAt desc with NO id tiebreak.");
      push("/sales", "sales, status=VOIDED", "/sales?status=VOIDED", "The one voided sale.");
      push("/sales", "sales, status=COMPLETED", "/sales?status=COMPLETED", "NOT_VOIDED_SALE: an OR carrying status: { isSet: false }, a MongoDB-only filter.");
      for (const ps of ["PAID", "PARTIAL_PAID", "CUSTOMER_ACCOUNT"]) push("/sales", "sales, paymentStatus=" + ps, "/sales?paymentStatus=" + ps, "An enum filter.");
      for (const sb of ["grandTotal", "amountOwed"]) push("/sales", "sales, sortBy=" + sb + " asc", "/sales?sortBy=" + sb + "&sortOrder=asc", "ORDERED BY A MONEY FLOAT with no tiebreak.");
      push("/sales", "sales, skip=2 take=3", "/sales?skip=2&take=3", "The same read paged: skip/take are translated by the database.");
      push("/sales", "sales, search=POS-00005", "/sales?search=POS-00005", "A case-insensitive contains across five ORed paths, three of them through relations.");
      push("/sales", "sales, search=water", "/sales?search=water", "The search reaching a line item's name through a some filter.");
      if (categories[0]) push("/sales", "sales of one category", "/sales?categoryId={SaleProductCategory:" + id(categories[0]._id) + "}", "lineItems.some.product.categoryId: a filter two relations deep.");
      if (shopTenantIds[0]) push("/sales", "sales of tenant " + tail(shopTenantIds[0]), "/sales?tenantId={Tenant:" + shopTenantIds[0] + "}", "A filter on a relation-backed id.");
      push("/sales", "sales, September 2026", "/sales?dateFrom=2026-09-01&dateTo=2026-09-30", "A date range on soldAt.");
      for (const s of sales) push("/sales/:saleId", "sale " + String(s.saleNumber), "/sales/{PosSale:" + id(s._id) + "}", "Every sale in the fixture, one request each" + (s.status === "VOIDED" ? " - THE VOIDED ONE." : "."));
      push("/sales/:saleId", "sale that does not exist", "/sales/" + WRONG, wrongWhy);

      // ---- the shop account (ledger) -------------------------------------------------------
      push("/ledger", "shop accounts", "/ledger", "MONEY IN NO COLUMN: each tenant's balance = sum(amountOwed of not-voided sales) - sum(payments), by groupBy. Reads NOT_VOIDED_SALE (isSet).");
      push("/ledger", "shop accounts, hasBalance=true", "/ledger?hasBalance=true", "The same, keeping only tenants who owe.");
      for (const t of shopTenantIds) push("/ledger/:tenantId", "shop account of tenant " + tail(t), "/ledger/{Tenant:" + t + "}", "MONEY IN NO COLUMN: outstandingBalance, totalOwedOnSales, totalPayments, over the tenant's sales and payments.");
      if (otherTenant) push("/ledger/:tenantId", "shop account of a tenant with no shop record " + tail(otherTenant._id), "/ledger/{Tenant:" + id(otherTenant._id) + "}", "Zero sales, zero payments: the sums over nothing.");
      push("/ledger/:tenantId", "shop account of a tenant that does not exist", "/ledger/" + WRONG, wrongWhy);

      // ---- products and their stock --------------------------------------------------------
      push("/products/categories", "product categories", "/products/categories", "Active categories, by name.");
      push("/products/categories", "product categories, includeInactive=true", "/products/categories?includeInactive=true", "The other branch of the where clause.");
      push("/products", "products", "/products", "MONEY: sellingPrice, unitCost. STOCK: quantityOnHand and the stock status computed from the product's batches.");
      push("/products", "products, sortBy=sellingPrice desc", "/products?sortBy=sellingPrice&sortOrder=desc", "Ordered by a price with no tiebreak.");
      if (categories[0]) push("/products", "products of one category", "/products?categoryId={SaleProductCategory:" + id(categories[0]._id) + "}", "A filter on a relation-backed id.");
      for (const p of products) {
        const t = "/products/{SaleProduct:" + id(p._id) + "}";
        push("/products/:productId", "product " + String(p.name), t, "Every product, with its stock receipts.");
        push("/products/:productId/batches", "batches of " + String(p.name), t + "/batches", "THE POLYMORPHIC COLUMN: StockBatch where itemKind = SHOP_PRODUCT and itemId = this product's id. MONEY: costPerUnit, totalCost. STOCK: quantityLeft.");
        push("/products/:productId/history", "history of " + String(p.name), t + "/history", "BOTH POLYMORPHIC COLUMNS: batches and draws by itemId, and each draw's sourceId followed to its sale line (SHOP_SALE_LINE, SHOP_SALE_VOID) or adjustment.");
      }
      push("/products/:productId", "product that does not exist", "/products/" + WRONG, wrongWhy);
      push("/products/:productId/batches", "batches of a product that does not exist", "/products/" + WRONG + "/batches", wrongWhy);
      push("/products/:productId/history", "history of a product that does not exist", "/products/" + WRONG + "/history", wrongWhy);
    }
    return out;
  },
};

export const LANES: Record<string, Lane> = {
  m1c,
  "m2-core-manager": m2CoreManager,
  "m2-accounting": m2Accounting,
  "m2-hrm-branches": m2HrmBranches,
  "m2-pos": m2Pos,
};

export function laneOrDie(name: string): Lane {
  const lane = LANES[name];
  if (!lane) throw new Error(`unknown comparator lane ${JSON.stringify(name)}; the lanes are ${Object.keys(LANES).join(", ")}`);
  return lane;
}
