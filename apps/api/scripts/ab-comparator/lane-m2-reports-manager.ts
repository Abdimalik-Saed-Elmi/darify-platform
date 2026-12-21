/*
 * M2 lane `m2-reports-manager` - PORTED ONTO MAIN BY TICKET 66 from origin/m2-reports-manager
 * (1653688e), scripts/ab-comparator/lanes.ts (its model-set and money-pointer requires, and lines
 * 859-1187: the lane's comment block, its constants and its `Lane` object), UNCHANGED except
 * `const m2ReportsManager` -> `export const`. Rules: rules-reports-manager.ts, byte-for-byte.
 */
import type { Lane, LogicalRequest, Principal } from "./lanes";
import { REPORTS_MANAGER_RULES } from "./rules-reports-manager";

const id = (v: unknown) => String(v);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const REPORTS_MANAGER_SET = require("../m2/model-set-reports-manager.json") as { models: string[] };
// eslint-disable-next-line @typescript-eslint/no-var-requires
const REPORTS_MANAGER_MONEY = (require("../m2/money-pointers-reports-manager.json") as { pointers: Record<string, string> }).pointers;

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
//      and refuses one that is not his. `account-statement`, `stock-valuation`,
//      `utility-profit` and the five `communication/*` reports do not; `tenant-history` and
//      `tenant-statement` take the manager's buildings from `req.managerScope`. The plan
//      therefore asks EVERY route that accepts `buildingId` for the building assigned to nobody:
//      on the thirteen the expected answer is the application's refusal, and on the others whatever
//      both sides answer is recorded. That is a fact about the application on BOTH sides, not a
//      difference of the port, and it is reported as a finding rather than compared away.
// =============================================================================================
const REPORTS_MANAGER_TENANT_CAP = 4;
/** The fixture's own window. Pinned, so no request reads the clock. */
const RM_FROM = "2026-07-01";
const RM_TO = "2026-11-25";

export const m2ReportsManager: Lane = {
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

      // ---- the two tenant reads: kept to the manager's buildings ----------------------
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
          reason: "SCOPE PROBE. Before SECURITY #26 this handler refused nothing and both sides answered 200 with the tenant's money (the finding). Since the owner's ruling of 6 Dec 2026 it calls denyIfManagerTenantDenied: both sides answer 403 BUILDING_ACCESS_DENIED (MongoDB too, since the review round put the `none` arm of managerTenantVisibleWhere first).",
          as,
        });
        out.push({
          route: `${R}/tenant-statement`,
          name: `manager ${who}: tenant-statement of a tenant OUTSIDE his buildings (${String(notMine.displayName)})`,
          template: `${R}/tenant-statement?tenantId={Tenant:${id(notMine._id)}}&${W}`,
          reason: "SCOPE PROBE, as on tenant-history: refused since SECURITY #26, 403 on both sides.",
          as,
        });
      }
      if (myTenants[0] && unassigned)
        out.push({
          route: `${R}/tenant-history`,
          name: `manager ${who}: tenant-history with the unassigned building (${String(unassigned.name)})`,
          template: `${R}/tenant-history?tenantId={Tenant:${id(myTenants[0]._id)}}&${W}&buildingId={Building:${id(unassigned._id)}}`,
          reason: "SCOPE PROBE: a building of the company that is not the manager's is refused, 403 BUILDING_ACCESS_DENIED on both sides.",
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
