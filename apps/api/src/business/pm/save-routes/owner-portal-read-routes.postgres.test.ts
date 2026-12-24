/**
 * THE OWNER'S PORTAL, ON A REAL POSTGRESQL: each route answers on NestJS what Express answered on the same rows (ADR-060, lane 5).
 *
 * How it works is in src/test-support/pg-read-routes.ts; the rows are src/test-support/reports-and-portals-seed.ts. Every
 * route is asked as the Owner, as another Owner of the same Company, as an Owner of another Company, as one who owns nothing,
 * as an admin and as nobody: an Owner sees its own and nothing else. The portal has reads only.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import path from "node:path";
import { hexId } from "@/test-support/pg-race";
import { day, proveReadRoutes, type Actor } from "@/test-support/pg-save-routes";
import type { ReadAsk, ReadRouteCase } from "@/test-support/pg-read-routes";
import { ADMIN, C, D_OWNER, LUUL, NIMCO, REQUEST, UNIT, made, seed } from "@/test-support/reports-and-portals-seed";

/** An Owner's login of the Company that owns no Unit. */
const HODO: Actor = { id: hexId(0xa202), name: "Hodo", role: "PROPERTY_OWNER", companyId: C, email: "hodo@example.test" };

type Params = Record<string, string>;
const others = (params?: Params): ReadAsk[] => [
  { why: "another Owner of the Company", actor: LUUL, params },
  { why: "an Owner of another Company", actor: D_OWNER, params },
  { why: "an Owner who owns nothing", actor: HODO, params },
  { why: "an admin is refused", actor: ADMIN, params },
  { why: "nobody signed in", actor: null, params },
];
const list = (route: string, more: ReadAsk[] = []): ReadRouteCase => ({ route: `GET ${route}`, mounts: ["property-owner"], asks: [{ why: "the Owner" }, ...more, ...others()] });
/** A route about one record: Nimco's own, then others' records asked for by her, then hers asked for by others. */
const one = (route: string, own: Params, theirs: Array<[why: string, params: Params]>): ReadRouteCase => ({
  route: `GET ${route}`,
  mounts: ["property-owner"],
  asks: [{ why: "the Owner's own", params: own }, ...theirs.map(([why, params]) => ({ why, params })), ...others(own)],
});
const PAGES: ReadAsk[] = [
  { why: "one a page, the second page", query: "page=2&limit=1" },
  { why: "bad input: a page that is none is the first", query: "page=nonsense&limit=-1" },
];
const NONE = "nonsense";

/** The ids the app makes in the seed are known only once it has run, so each is read when the case is asked. */
const madeParam = (param: string, key: keyof typeof made): Params => Object.defineProperty({}, param, { enumerable: true, get: () => made[key] }) as Params;

const cases: ReadRouteCase[] = [
  list("/dashboard"),
  list("/financials"),
  list("/units"),
  one("/units/:unitId", { unitId: UNIT.h1 }, [
    ["another Owner's Unit", { unitId: UNIT.b1 }],
    ["a Unit nobody owns", { unitId: UNIT.h2 }],
    ["another Company's Unit", { unitId: UNIT.foreign }],
    ["bad input: a Unit that is none", { unitId: NONE }],
  ]),
  list("/maintenance-requests", [
    { why: "of one Unit", query: `unitId=${UNIT.h1}` },
    { why: "of another Owner's Unit", query: `unitId=${UNIT.b1}` },
    { why: "one status", query: "status=COMPLETED" },
    { why: "one priority", query: "priority=URGENT" },
    { why: "searched", query: "search=PUMP" },
    { why: "one a page, the second page", query: "page=2&limit=1" },
    { why: "bad input: a status that is none", query: "status=NONSENSE" },
  ]),
  one("/maintenance-requests/:maintenanceId", { maintenanceId: REQUEST.h1Pump }, [
    ["one on another Owner's Unit", { maintenanceId: REQUEST.b1Roof }],
    ["one on a Unit nobody owns", { maintenanceId: REQUEST.h2Door }],
    ["one of the Building, on no Unit", { maintenanceId: REQUEST.hall }],
    ["another Company's request", { maintenanceId: REQUEST.foreign }],
    ["bad input: a request that is none", { maintenanceId: NONE }],
  ]),
  list("/owner-invoices", PAGES),
  one("/owner-invoices/:ownerInvoiceId", madeParam("ownerInvoiceId", "nimcoNov"), [
    ["one not paid yet", madeParam("ownerInvoiceId", "nimcoDec")],
    ["another Owner's Invoice", madeParam("ownerInvoiceId", "luulNov")],
    ["another Company's Invoice", madeParam("ownerInvoiceId", "foreignInvoice")],
    ["bad input: an Invoice that is none", { ownerInvoiceId: NONE }],
  ]),
  list("/owner-invoice-payments", PAGES),
  one("/owner-invoice-payments/:paymentId", madeParam("paymentId", "nimcoPaid"), [
    ["another Owner's payment", madeParam("paymentId", "luulPaid")],
    ["another Company's payment", madeParam("paymentId", "foreignPaid")],
    ["bad input: a payment that is none", { paymentId: NONE }],
  ]),
  list("/pdf-context"),
];

proveReadRoutes({
  name: "owner_portal",
  group: /^GET \/api\/v1\/property-owner(\/|$)/,
  mounts: { "property-owner": { actor: NIMCO } },
  seed: async (app) => {
    await seed(app);
    await app.insert("user", { id: HODO.id, company_id: C, email: HODO.email, name: HODO.name, role: HODO.role, is_active: true, created_at: day("2026-01-02"), updated_at: day("2026-11-20") });
  },
  reads: { recording: path.join(__dirname, "__recordings__", "owner-portal-reads.json"), cases },
});
