/**
 * THE TENANT'S PORTAL, ON A REAL POSTGRESQL: each read answers on NestJS what Express answered on the same rows (ADR-060, lane 5).
 *
 * How it works is in src/test-support/pg-read-routes.ts; the rows are src/test-support/reports-and-portals-seed.ts. Every
 * route is asked as the Tenant, as another Tenant of the same Company, as a Tenant of another Company, as a login that has no
 * Tenant behind it, as an admin and as nobody: a Tenant sees its own and nothing else.
 *
 * The portal's two saves (pay-waafi and waafi-cancel) are asked in ./payment-save-routes.postgres.test.ts, with what a read
 * of an open attempt settles; here every attempt is settled, so no read changes a table.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import path from "node:path";
import { hexId } from "@/test-support/pg-race";
import { day, proveReadRoutes, type Actor } from "@/test-support/pg-save-routes";
import type { ReadAsk, ReadRouteCase } from "@/test-support/pg-read-routes";
import { ADMIN, AMINA, BILL, C, CALI, D_TENANT, HODAN, INVOICE, LEASE, PAYMENT, TENANT, UNIT, seed } from "@/test-support/reports-and-portals-seed";

/** A tenant's login that no Tenant of the Company is linked to. */
const IDIL: Actor = { id: hexId(0xa201), name: "Idil", role: "TENANT", companyId: C, email: "idil@example.test" };
/** One attempt with WaafiPay of Amina's, taken; one of Cali's, refused. */
const REF = { amina: "waafi-ref-amina", cali: "waafi-ref-cali" };

type Params = Record<string, string>;
/** The askers, each for the same record: Amina's own. */
const others = (params?: Params): ReadAsk[] => [
  { why: "another Tenant of the Company", actor: CALI, params },
  { why: "a Tenant of another Company", actor: D_TENANT, params },
  { why: "a login with no Tenant behind it", actor: IDIL, params },
  { why: "an admin is refused", actor: ADMIN, params },
  { why: "nobody signed in", actor: null, params },
];
const list = (route: string): ReadRouteCase => ({ route: `GET ${route}`, mounts: ["tenant"], asks: [{ why: "the Tenant" }, ...others()] });
/** A route about one record: Amina's own, then others' records asked for by her, then hers asked for by others. */
const one = (route: string, own: Params, theirs: Array<[why: string, params: Params]>): ReadRouteCase => ({
  route: `GET ${route}`,
  mounts: ["tenant"],
  asks: [{ why: "the Tenant's own", params: own }, ...theirs.map(([why, params]) => ({ why, params })), ...others(own)],
});
const LEASES: Array<[string, Params]> = [
  ["another Tenant's Lease", { leaseId: LEASE.h2 }],
  ["a Lease in another Building", { leaseId: LEASE.b1 }],
  ["another Company's Lease", { leaseId: LEASE.foreign }],
  ["bad input: a Lease that is none", { leaseId: "nonsense" }],
];

const cases: ReadRouteCase[] = [
  list("/dashboard"),
  list("/leases"),
  one("/leases/:leaseId", { leaseId: LEASE.h1 }, LEASES),
  one("/leases/:leaseId/schedules", { leaseId: LEASE.h1 }, LEASES),
  one("/leases/:leaseId/payments", { leaseId: LEASE.h1 }, LEASES),
  list("/maintenance-requests"),
  list("/utility-bills"),
  one("/utility-bills/:billId", { billId: BILL.h1Nov }, [
    ["one already paid", { billId: BILL.h1Oct }],
    ["a draft is not shown", { billId: BILL.h1Draft }],
    ["another Tenant's bill", { billId: BILL.h2Nov }],
    ["another Company's bill", { billId: BILL.foreign }],
    ["bad input: a bill that is none", { billId: "nonsense" }],
  ]),
  list("/invoices"),
  one("/invoices/:invoiceId", { invoiceId: INVOICE.h1Nov }, [
    ["one with a utility charge", { invoiceId: INVOICE.h1Dec }],
    ["a cancelled one", { invoiceId: INVOICE.cancelled }],
    ["another Tenant's Invoice", { invoiceId: INVOICE.h2Dec }],
    ["another Company's Invoice", { invoiceId: INVOICE.foreign }],
    ["bad input: an Invoice that is none", { invoiceId: "nonsense" }],
  ]),
  one("/invoices/:invoiceId/waafi-status/:referenceId", { invoiceId: INVOICE.h1Oct, referenceId: REF.amina }, [
    ["under another Invoice of the Tenant", { invoiceId: INVOICE.h1Nov, referenceId: REF.amina }],
    ["another Tenant's attempt", { invoiceId: INVOICE.h2Dec, referenceId: REF.cali }],
    ["another Tenant's attempt under one's own Invoice", { invoiceId: INVOICE.h1Oct, referenceId: REF.cali }],
    ["bad input: a reference that is none", { invoiceId: INVOICE.h1Oct, referenceId: "nonsense" }],
  ]),
  list("/payments"),
];

proveReadRoutes({
  name: "tenant_portal",
  group: /^GET \/api\/v1\/tenant(\/|$)/,
  mounts: { tenant: { actor: AMINA } },
  seed: async (app) => {
    await seed(app);
    const at = { updated_at: day("2026-11-20") };
    await app.insert("user", { id: IDIL.id, company_id: C, email: IDIL.email, name: IDIL.name, role: IDIL.role, is_active: true, created_at: day("2026-01-02"), ...at });
    // A Tenant's list of requests is of those it reported itself.
    for (const [n, unit_id, who, title, date] of [[1, UNIT.h1, AMINA, "Kitchen light", "2026-12-01"], [2, UNIT.h1, AMINA, "Broken lock", "2026-12-04"], [3, UNIT.h2, CALI, "No water", "2026-12-03"]] as const) {
      await app.insert("maintenance_request", { id: hexId(0x9700 + n), company_id: C, building_id: HODAN, unit_id, title, description: title, status: "OPEN", priority: "LOW", reported_at: day(date), created_at: day(date), reported_by_id: who.id, ...at });
    }
    for (const [n, reference_id, invoice_id, tenant_id, amount, extra] of [
      [1, REF.amina, INVOICE.h1Oct, TENANT.h1, 400, { status: "COMPLETED", response_code: "2001", financial_payment_id: PAYMENT.h1Oct, completed_at: day("2026-10-04"), raw_response: { responseCode: "2001", params: { state: "APPROVED" } } }],
      [2, REF.cali, INVOICE.h2Dec, TENANT.h2, 100.5, { status: "FAILED", response_code: "5206", response_msg: "Not enough money", raw_response: { responseCode: "5206" } }],
    ] as const) {
      await app.insert("waafipay_transactions", { id: hexId(0x9600 + n), company_id: C, reference_id, invoice_id, tenant_id, amount, phone: "252615550100", created_at: day("2026-10-04"), ...extra, ...at });
    }
  },
  reads: { recording: path.join(__dirname, "__recordings__", "tenant-portal-reads.json"), cases },
});
