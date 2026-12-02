/*
 * THE m2-admin-reports LANE: the 23 read routes of admin/reports (Report.Routes.ts).
 *
 * Eighteen money and occupancy reports and five communication reports. Every one is a GET, every
 * one is scoped by Company through the admin chain, and almost every figure in them is MONEY THAT
 * IS IN NO COLUMN - a collected total, an outstanding balance, a running balance, a stock value at
 * cost. That is why this lane's money map is classified pointer by pointer and not only derived.
 *
 * THE PLAN'S ONE DELIBERATE CHOICE, AND ITS COST. Every dated request carries an EXPLICIT range.
 * `resolveReportDateRange` (validation/admin/report/ReportValidation.ts) answers `to = new Date()`
 * when no end is given and echoes it in `meta.range`, so a default-range request differs between
 * the two sides by the milliseconds between two servers reading their clocks, and its body changes
 * every day. The accounting lane's declarations "expired at midnight" for exactly that reason. A
 * declaration pinned by content cannot hold a clock, so the plan does not ask for one:
 *
 *   chose EXPLICIT RANGES because a default range is `new Date()`; the cost, declared here, is
 *   that the DEFAULT-RANGE code path of the dated reports (the `defaultMonthsBack` arithmetic and
 *   the `period=` shortcuts today / this_week / this_month / this_year / all_time) is NOT
 *   exercised by this lane. It is date arithmetic in the handler, above the database, and it is
 *   the same code on both sides.
 *
 * The routes with no range at all (outstanding, occupancy-vacancy, dashboard-financials with no
 * period, and the occupancy snapshot) read the clock inside the service. Those ARE asked, because
 * that is the only way to ask them; what they answer moves with the calendar, and a declaration on
 * one of them is dated in its own reason.
 *
 * The plan is built from the MongoDB side's OWN ROWS - every building, every tenant, every Cash &
 * Bank account, every expense category - so a row added to the fixture adds requests.
 */
import fs from "fs";
import path from "path";
import type { Lane, LogicalRequest, Principal } from "./lanes";
import { MONEY_POINTERS } from "./normalisation";
import { ADMIN_REPORTS_MONEY_POINTERS, ADMIN_REPORTS_RULES } from "./rules-admin-reports";

const id = (v: unknown) => String(v);
const R = "/api/v1/admin/reports";

/*
 * THE MODELS THE COMPARATOR RESOLVES IDS THROUGH: the lane's whole migrated set, read from the same
 * declaration the migration ran from, so the two cannot drift. The accounting lane paid two runs to
 * learn that a `resolve-id` rule naming a model absent from this list resolves nothing; a report
 * can return the id of anything it aggregates over, so nothing is left out.
 */
const SET = JSON.parse(fs.readFileSync(path.resolve(__dirname, "..", "m2", "model-set-admin-reports.json"), "utf8")) as {
  models: string[];
  derivedTables: Record<string, unknown>;
  sharedIdentity?: Record<string, unknown>;
};
/*
 * MINUS THE MODELS THAT CARRY ANOTHER MODEL'S ID AS THEIR OWN (`sharedIdentity`). run.ts keys its
 * resolution map by id alone, and a UnitLettingGuard's id IS its Unit's id on both sides, so with
 * the guard in this list the last model read wins the id: pass 2 of this lane reported 68 Unit ids
 * as "the PostgreSQL id resolves to a UnitLettingGuard, and this field is declared to be a Unit".
 * The guard has no identity of its own to resolve; its rows are still counted and checksummed by
 * the migration's own measurement.
 */
const FIXTURE_MODELS = SET.models.filter((m) => !(m in SET.derivedTables) && !(m in (SET.sharedIdentity ?? {})));

/*
 * Model -> MongoDB collection, for every model the MongoDB schema maps to another name. Read out of
 * the generated MongoDB client rather than typed, for the reason run.ts gives: a count taken under
 * the wrong name reads 0.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
// TICKET 66: main's ticket-53 Mongo-client resolution (pnpm generates the client inside its store), the ONE change to this file.
const { Prisma: MongoPrisma } = require("@prisma/client");
const MONGO_COLLECTIONS: Record<string, string> = {};
for (const m of MongoPrisma.dmmf.datamodel.models as Array<{ name: string; dbName: string | null }>) {
  if (m.dbName && m.dbName !== m.name && FIXTURE_MODELS.includes(m.name)) MONGO_COLLECTIONS[m.name] = m.dbName;
}

/** The whole fixture, and one month inside it: a range filter that is off by a boundary shows here. */
const WHOLE = "from=2026-07-01&to=2026-11-30";
const SEPTEMBER = "from=2026-09-01&to=2026-09-30";

export const m2AdminReports: Lane = {
  name: "m2-admin-reports",
  fixtureModels: FIXTURE_MODELS,
  mongoCollections: MONGO_COLLECTIONS,
  rules: ADMIN_REPORTS_RULES,
  moneyPointers: { ...MONEY_POINTERS, ...ADMIN_REPORTS_MONEY_POINTERS },
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const all = (name: string, sort: Record<string, 1>) => ctx.db.collection(name).find({}).sort(sort).toArray();
    const users = await all("User", { email: 1 });
    const tenants = await all("Tenant", { _id: 1 });
    const accounts = await all("Account", { name: 1 });
    const categories = await all("ExpenseCategory", { name: 1 });

    // The company's own ADMIN, so `req.user.id` is a real User row on both sides rather than the
    // harness's placeholder string.
    const admin = users.find((u) => u.role === "ADMIN" && !u.isDeleted);
    if (!admin) throw new Error("the fixture holds no ADMIN user, so the admin portal has no principal");
    const as: Principal = { userMongoId: id(admin._id), role: "ADMIN" };

    const add = (route: string, name: string, query: string, reason: string) =>
      out.push({ route: `${R}/${route}`, name, template: `${R}/${route}${query ? `?${query}` : ""}`, reason, as });
    const perBuilding = (route: string, label: string, query: string, reason: string) => {
      for (const b of ctx.buildings)
        add(route, `${label}, building ${String(b.name)}`, `${query ? `${query}&` : ""}buildingId={Building:${id(b._id)}}`, reason);
    };

    // ---- dashboard-financials ---------------------------------------------------------------
    add("dashboard-financials", "dashboard financials, no period", "", "The dashboard money block over everything the company holds: collected, outstanding, deposits. No range, so no clock in the request.");
    add("dashboard-financials", "dashboard financials, whole fixture", WHOLE, "The same block over an explicit range (the legacy from/to path).");
    add("dashboard-financials", "dashboard financials, month 2026-10", "periodMode=month&month=2026-10", "The periodMode=month path: one billing month, resolved in the Company zone (Africa/Mogadishu).");
    add("dashboard-financials", "dashboard financials, year 2026", "periodMode=year&year=2026", "The periodMode=year path.");
    perBuilding("dashboard-financials", "dashboard financials, year 2026", "periodMode=year&year=2026", "The building filter on the money block, for every building.");

    // ---- rent-collection --------------------------------------------------------------------
    add("rent-collection", "rent collection, year 2026", "periodMode=year&year=2026", "The rent roll for the whole year the fixture lives in: every schedule, what was billed and what was collected.");
    add("rent-collection", "rent collection, month 2026-10", "periodMode=month&month=2026-10", "One billing month.");
    add("rent-collection", "rent collection, custom September", `periodMode=custom&${SEPTEMBER}`, "The custom-range path.");
    for (const status of ["PENDING", "PARTIALLY_PAID", "PAID", "OVERDUE", "UNPAID", "PAID_OR_PARTIAL"])
      add("rent-collection", `rent collection, year 2026, status ${status}`, `periodMode=year&year=2026&status=${status}`, "The status filter, every value the schema admits: each is a different WHERE over schedules and invoices.");
    perBuilding("rent-collection", "rent collection, year 2026", "periodMode=year&year=2026", "The building filter, for every building.");

    // ---- the dated reports that take the shared range query ----------------------------------
    const dated: Array<[string, string]> = [
      ["maintenance-summary", "Maintenance requests by status, priority and building."],
      ["maintenance-costs", "What maintenance cost: expenses and supplies used against requests."],
      ["expenses", "The expenses report: rows, totals and the by-category breakdown."],
      ["expense-analysis", "Expenses over time and by category."],
      ["monthly-income", "Income bucketed by month: collected money by period."],
      ["occupancy", "The occupancy snapshot (which reads the clock) and its trend over the range."],
      ["lease-analytics", "Leases started, ended and expiring, with their rent."],
      ["building-performance", "Per-building income, expenses and occupancy."],
    ];
    for (const [route, what] of dated) {
      add(route, `${route}, whole fixture`, WHOLE, what);
      add(route, `${route}, September only`, SEPTEMBER, `${what} One month inside the fixture, so a range boundary that moves between the two engines shows.`);
      perBuilding(route, `${route}, whole fixture`, WHOLE, `${what} Filtered to one building, for every building.`);
    }
    for (const g of ["quarterly", "yearly"]) {
      add("monthly-income", `monthly-income, whole fixture, ${g}`, `${WHOLE}&granularity=${g}`, "The bucket granularity: the same money, summed into different buckets.");
      add("expense-analysis", `expense-analysis, whole fixture, ${g}`, `${WHOLE}&granularity=${g}`, "The bucket granularity.");
      add("occupancy", `occupancy, whole fixture, ${g}`, `${WHOLE}&granularity=${g}`, "The bucket granularity of the trend.");
    }
    for (const c of categories)
      add("expenses", `expenses, whole fixture, category ${String(c.name)}`, `${WHOLE}&categoryId={ExpenseCategory:${id(c._id)}}`, "The category filter, for every expense category the company holds.");

    // ---- overdue: asOf is the end of the range -----------------------------------------------
    add("overdue", "overdue as of 2026-11-30", "to=2026-11-30", "Overdue rent schedules as of a stated day: the as-of is the end of the range, so it is given.");
    add("overdue", "overdue as of 2026-09-30", "to=2026-09-30", "The same, two months earlier: a different set of schedules is overdue.");
    perBuilding("overdue", "overdue as of 2026-11-30", "to=2026-11-30", "The building filter, for every building.");

    // ---- no range at all ----------------------------------------------------------------------
    add("outstanding", "outstanding by lease and building", "", "What is owed, by lease and by building. No range.");
    perBuilding("outstanding", "outstanding", "", "The building filter, for every building.");
    add("occupancy-vacancy", "occupancy and vacancy", "", "Every unit, occupied or vacant, with its lease and tenants. No range.");
    perBuilding("occupancy-vacancy", "occupancy and vacancy", "", "The building filter, for every building.");

    // ---- per tenant ---------------------------------------------------------------------------
    for (const t of tenants) {
      const tid = id(t._id);
      add("tenant-history", `tenant history of tenant ${tid}`, `${WHOLE}&tenantId={Tenant:${tid}}`, "The leases, invoices and payments of one tenant over the range, for EVERY tenant rather than one.");
      add("tenant-statement", `tenant statement of tenant ${tid}`, `${WHOLE}&tenantId={Tenant:${tid}}`, "THE STATEMENT: an opening balance, every charge and payment, and a RUNNING BALANCE - money in no column, for every tenant.");
    }
    if (tenants[0]) {
      const tid = id(tenants[0]._id);
      add("tenant-statement", `tenant statement of tenant ${tid}, September only`, `${SEPTEMBER}&tenantId={Tenant:${tid}}`, "A range that starts AFTER the first charge, so the opening balance is a computed sum rather than zero.");
      for (const b of ctx.buildings)
        add("tenant-history", `tenant history of tenant ${tid}, building ${String(b.name)}`, `${WHOLE}&tenantId={Tenant:${tid}}&buildingId={Building:${id(b._id)}}`, "The building filter on the history of one tenant.");
    }
    add("tenant-history", "tenant history with no tenantId", WHOLE, "The refusal: tenantId is required. A 400 both sides must agree on.");
    add("tenant-statement", "tenant statement with no tenantId", WHOLE, "The refusal: tenantId is required.");
    add("tenant-statement", "tenant statement of a tenant that does not exist", `${WHOLE}&tenantId=000000000000000000000000`, "The not-found answer: an id that is no Tenant on either side.");

    // ---- per Cash & Bank account ---------------------------------------------------------------
    for (const a of accounts) {
      const aid = id(a._id);
      add("account-statement", `account statement of ${String(a.name)}, whole fixture`, `${WHOLE}&accountId={Account:${aid}}`, "THE CASH & BANK STATEMENT: opening balance, every movement and a running balance, for every account.");
      add("account-statement", `account statement of ${String(a.name)}, September only`, `${SEPTEMBER}&accountId={Account:${aid}}`, "A range that starts after the first movement on the account, so the OPENING BALANCE is computed from what came before it.");
    }
    add("account-statement", "account statement with no accountId", WHOLE, "The refusal: accountId is required.");

    // ---- stock valuation ------------------------------------------------------------------------
    for (const kind of ["SUPPLY", "SHOP_PRODUCT", "ALL"])
      add("stock-valuation", `stock valuation as of 2026-11-30, ${kind}`, `asOf=2026-11-30&kind=${kind}`, "Stock on hand at cost, batch by batch, as of a stated day: quantity left times the cost of each batch.");
    add("stock-valuation", "stock valuation as of 2026-08-31, ALL", "asOf=2026-08-31&kind=ALL", "AS OF AN EARLIER DAY: the report rewinds draws and adjustments made after it, so this is the arithmetic and not the stored quantity.");

    // ---- utility profit --------------------------------------------------------------------------
    add("utility-profit", "utility profit, 2026-06 to 2026-11", "fromMonth=2026-06&toMonth=2026-11", "In-house utilities: bought against billed, lost, cost, income and profit per building, month and utility.");
    for (const u of ["ELECTRICITY", "WATER", "WASTE"])
      add("utility-profit", `utility profit, 2026-06 to 2026-11, ${u}`, `fromMonth=2026-06&toMonth=2026-11&utilityType=${u}`, "The utility filter, every value the handler admits.");
    perBuilding("utility-profit", "utility profit, 2026-06 to 2026-11", "fromMonth=2026-06&toMonth=2026-11", "The building filter, for every building.");
    add("utility-profit", "utility profit, start after end", "fromMonth=2026-11&toMonth=2026-06", "The refusal: the start month must be before the end month.");

    // ---- communication ---------------------------------------------------------------------------
    const comms: Array<[string, string]> = [
      ["communication/sms-delivery", "SMS delivery overview: sent, delivered and failed counts and rates."],
      ["communication/sms-failed", "The failed SMS list, paged."],
      ["communication/sms-by-building", "SMS volume by building."],
      ["communication/rent-reminder-effectiveness", "Rent reminders against the payments that followed them."],
      ["communication/sms-export", "The SMS export, a CSV stream."],
    ];
    for (const [route, what] of comms) {
      add(route, `${route}, whole fixture`, WHOLE, `${what} THE FIXTURE HOLDS ONE SmsMessage AND NO SmsBatch (model-set-admin-reports.json, declaredReductions), so this is the report over almost nothing on both sides.`);
      perBuilding(route, `${route}, whole fixture`, WHOLE, `${what} Filtered to one building.`);
    }
    for (const status of ["SENT", "FAILED"]) {
      add("communication/sms-delivery", `communication/sms-delivery, whole fixture, status ${status}`, `${WHOLE}&status=${status}`, "The status filter. The one message the fixture holds is SENT.");
      add("communication/sms-export", `communication/sms-export, whole fixture, status ${status}`, `${WHOLE}&status=${status}`, "The status filter on the export.");
    }
    add("communication/sms-failed", "communication/sms-failed, whole fixture, page 1 limit 2", `${WHOLE}&page=1&limit=2`, "Paging on the failed list.");
    add("communication/rent-reminder-effectiveness", "communication/rent-reminder-effectiveness, whole fixture, 30-day window", `${WHOLE}&windowDays=30`, "The attribution window.");

    // ---- the shared refusals, once each ------------------------------------------------------------
    add("monthly-income", "monthly-income, a malformed month", "month=2026-13-01", "The validation refusal: a 400 from the shared query schema, which both sides must agree on.");
    add("expenses", "expenses, a building that is not in the company", `${WHOLE}&buildingId=000000000000000000000000`, "The not-found answer of the building guard every dated report shares.");

    return out;
  },
};
