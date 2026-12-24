/**
 * THE REPORTS OF THE ADMINISTRATOR AND OF THE PLATFORM, AND THE DASHBOARDS, ON A REAL POSTGRESQL: each answers on NestJS what
 * Express answered on the same rows (ADR-060, lane 5).
 *
 * How it works is in src/test-support/pg-read-routes.ts; the rows are ./reports-and-portals-seed.ts. Every report is asked
 * for the whole Company, for one Building, for a Building of another Company, with bad input, as another Company's admin, as
 * a manager and as nobody; and the manager mount's the same, as each of three managers.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import path from "node:path";
import { proveReadRoutes } from "@/test-support/pg-save-routes";
import type { ReadAsk, ReadRouteCase } from "@/test-support/pg-read-routes";
import { ADMIN, AMINA, BAKARA, BATCH, CASH, CATEGORY, D_ADMIN, D_BUILDING, D_MANAGER, D_UTIL, HODAN, MANAGER, OTHER_MANAGER, PLATFORM, TENANT, UTIL, seed } from "@/test-support/reports-and-portals-seed";

const NOBODY: ReadAsk = { why: "nobody signed in", actor: null };
const REFUSED: ReadAsk[] = [{ why: "a manager is refused", actor: MANAGER }, NOBODY];
/** The last quarter: every row of the seed that carries money is in it. */
const QUARTER = "from=2026-10-01&to=2026-12-31";
const BAD_DATE: ReadAsk = { why: "bad input: a date that is none", query: "from=yesterday" };
const TWO_COMPANIES: ReadAsk[] = [{ why: "the whole Company, with no dates given" }, { why: "another Company's admin sees its own only", actor: D_ADMIN }];
const BUILDINGS: ReadAsk[] = [
  { why: "one Building", query: `${QUARTER}&buildingId=${HODAN}` },
  { why: "the other Building", query: `${QUARTER}&buildingId=${BAKARA}` },
  { why: "another Company's Building", query: `buildingId=${D_BUILDING}` },
];
const report = (name: string, more: ReadAsk[] = [], bad: ReadAsk = BAD_DATE): ReadRouteCase => ({
  route: `GET /reports/${name}`,
  mounts: ["admin"],
  asks: [...TWO_COMPANIES, { why: "the last quarter", query: QUARTER }, ...BUILDINGS, bad, ...more, ...REFUSED],
});
/** A report of one Tenant or one Cash & Bank Account: it needs its id. */
const reportOf = (name: string, param: string, own: string, other: string, foreign: string, more: ReadAsk[] = []): ReadRouteCase => ({
  route: `GET /reports/${name}`,
  mounts: ["admin"],
  asks: [
    { why: "the usual sender", query: `${param}=${own}` },
    { why: "the last quarter", query: `${param}=${own}&${QUARTER}` },
    { why: "another one of the Company", query: `${param}=${other}&${QUARTER}` },
    { why: "another Company's record", query: `${param}=${foreign}` },
    { why: "another Company's admin", query: `${param}=${own}`, actor: D_ADMIN },
    { why: "bad input: no id" },
    { ...BAD_DATE, query: `${param}=${own}&from=yesterday` },
    ...more,
    ...REFUSED.map((r) => ({ ...r, query: `${param}=${own}` })),
  ],
});

const PERIODS: ReadAsk[] = [
  { why: "one month", query: "periodMode=month&month=2026-11" },
  { why: "one year", query: "periodMode=year&year=2026" },
  { why: "all time", query: "periodMode=all" },
  { why: "bad input: a month that is none", query: "periodMode=month&month=November" },
];
const reports: ReadRouteCase[] = [
  report("dashboard-financials", PERIODS),
  report("maintenance-summary"),
  report("rent-collection", [...PERIODS, { why: "unpaid only", query: `${QUARTER}&status=UNPAID` }, { why: "paid or partly", query: `${QUARTER}&status=PAID_OR_PARTIAL` }, { why: "bad input: a status that is none", query: "status=NONSENSE" }]),
  report("expenses", [{ why: "one category", query: `${QUARTER}&categoryId=${CATEGORY.cleaning}` }]),
  report("occupancy-vacancy"),
  report("maintenance-costs"),
  reportOf("tenant-history", "tenantId", TENANT.h1, TENANT.b1, TENANT.foreign, [{ why: "in one Building", query: `tenantId=${TENANT.h1}&buildingId=${HODAN}` }, { why: "in a Building the Tenant is not in", query: `tenantId=${TENANT.h1}&buildingId=${BAKARA}` }]),
  reportOf("tenant-statement", "tenantId", TENANT.h1, TENANT.h2, TENANT.foreign),
  reportOf("account-statement", "accountId", CASH.bank, CASH.mobile, CASH.foreign),
  report("monthly-income", [{ why: "by quarter", query: `${QUARTER}&granularity=quarterly` }, { why: "bad input: a granularity that is none", query: "granularity=daily" }]),
  report("overdue"),
  report("outstanding"),
  report("occupancy"),
  report("lease-analytics"),
  report("expense-analysis"),
  report("building-performance"),
  {
    route: "GET /reports/stock-valuation",
    mounts: ["admin"],
    asks: [
      ...TWO_COMPANIES, { why: "as of a day before the stock came in", query: "asOf=2026-10-01" }, { why: "Supplies and Shop Products", query: "kind=ALL" },
      { why: "bad input: a kind that is none", query: "kind=BRICKS" }, { why: "bad input: a date that is none", query: "asOf=yesterday" }, ...REFUSED,
    ],
  },
  {
    route: "GET /reports/utility-profit",
    mounts: ["admin"],
    asks: [
      ...TWO_COMPANIES, ...BUILDINGS, { why: "November", query: "fromMonth=2026-11&toMonth=2026-11" }, { why: "electricity", query: "utilityType=electricity" }, { why: "water", query: "utilityType=water" },
      { why: "bad input: the months the wrong way round", query: "fromMonth=2026-12&toMonth=2026-11" }, ...REFUSED,
    ],
  },
  report("communication/sms-delivery", [{ why: "one batch", query: `batchId=${BATCH.rent}` }, { why: "failed only", query: "status=FAILED" }]),
  report("communication/sms-failed", [{ why: "one a page, the second page", query: "page=2&limit=1" }, { why: "another Company's batch", query: `batchId=${BATCH.foreign}` }, { why: "bad input: a page size over the most", query: "limit=101" }]),
  report("communication/sms-by-building"),
  report("communication/rent-reminder-effectiveness", [{ why: "within 30 days", query: `${QUARTER}&windowDays=30` }, { why: "bad input: more days than the most", query: "windowDays=91" }]),
  report("communication/sms-export", [{ why: "failed only", query: "status=FAILED" }]),
];

/**
 * The same reports as a manager: everything the administrator is asked, as the manager of HODAN (BAKARA is a
 * Building he does not manage), then as a manager of BAKARA and of another Company. The Account Statement and the stock valuation
 * carry no Building: a manager gets the whole Company's, as the administrator does.
 */
const managerReports: ReadRouteCase[] = reports.map(({ route, asks }) => {
  const own = asks.filter((ask) => !("actor" in ask)).map((ask) => ({ ...ask, why: ask.why.replace("the whole Company", "all his Buildings").replace("the other Building", "a Building he does not manage") }));
  const { query } = own[0];
  const as = (why: string, actor: ReadAsk["actor"]): ReadAsk => ({ why, actor, query });
  return {
    route,
    mounts: ["manager"],
    asks: [
      ...own, as("a manager of another Building", OTHER_MANAGER), as("another Company's manager", D_MANAGER),
      as("an administrator is refused", ADMIN), as("a tenant is refused", AMINA), as("nobody signed in", null),
    ],
  };
});

const platformOnly: ReadAsk[] = [{ why: "an administrator is refused", actor: ADMIN }, { why: "a tenant is refused", actor: AMINA }, NOBODY];
const others: ReadRouteCase[] = [
  { route: "GET /reports/platform-summary", mounts: ["global"], asks: [{ why: "the usual sender" }, ...platformOnly] },
  { route: "GET /reports/companies-financials", mounts: ["global"], asks: [{ why: "the usual sender" }, { why: "the last quarter", query: QUARTER }, BAD_DATE, ...platformOnly] },
  { route: "GET /dashboard/overview", mounts: ["global"], asks: [{ why: "the usual sender" }, ...platformOnly] },
  { route: "GET /dashboard/platform", mounts: ["global"], asks: [{ why: "the usual sender" }, ...platformOnly] },
  {
    route: "GET /dashboard",
    mounts: ["admin", "manager"],
    asks: [
      { why: "the usual sender" },
      { why: "one Building", query: `buildingId=${HODAN}` },
      { why: "a Building this manager has not, for an admin the other Building", query: `buildingId=${BAKARA}` },
      { why: "another Company's Building", query: `buildingId=${D_BUILDING}` },
      { why: "a manager of another Building sees its own only", actor: OTHER_MANAGER, mounts: ["manager"] },
      { why: "another Company's manager sees its own only", actor: D_MANAGER, mounts: ["manager"] },
      { why: "another Company's admin sees its own only", actor: D_ADMIN, mounts: ["admin"] },
      { why: "a manager is refused", actor: MANAGER, mounts: ["admin"] },
      { why: "an administrator is refused", actor: ADMIN, mounts: ["manager"] },
      NOBODY,
    ],
  },
  {
    route: "GET /dashboard",
    mounts: ["utility"],
    asks: [
      { why: "the usual sender" }, { why: "one month", query: "periodMode=month&month=2026-11" }, { why: "another Company's provider sees its own only", actor: D_UTIL },
      { why: "bad input: a month that is none", query: "periodMode=month&month=November" }, { why: "an administrator is refused", actor: ADMIN }, NOBODY,
    ],
  },
];

proveReadRoutes({
  name: "reports and dashboards",
  group: /^GET \/api\/v1\/((admin|global)\/(reports|dashboard)|manager\/(reports|dashboard)|utility\/dashboard)(\/|$)/,
  mounts: { admin: { actor: ADMIN }, manager: { actor: MANAGER }, global: { actor: PLATFORM }, utility: { actor: UTIL } },
  seed,
  reads: { recording: path.join(__dirname, "__recordings__", "report-reads.json"), cases: [...reports, ...managerReports, ...others] },
});
