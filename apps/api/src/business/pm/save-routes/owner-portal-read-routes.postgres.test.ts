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
import { expect } from "vitest";
import { hexId } from "@/test-support/pg-race";
import { day, proveReadRoutes, type Actor, type SaveRouteApp } from "@/test-support/pg-save-routes";
import type { ReadAsk, ReadRouteCase } from "@/test-support/pg-read-routes";
import { ADMIN, BAKARA, C, CASH, D_OWNER, HODAN, LEASE, LUUL, NIMCO, PAYMENT, REQUEST, TENANT, UNIT, made, seed } from "@/test-support/reports-and-portals-seed";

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

// ------------------------------------------------------------------ the rent of the year

/** H1's rent of a month of 2026, billed and paid on `paidAt` as the Payment screen posts it: into the books and the Owner's ledger. */
async function rentPaid(app: SaveRouteApp, n: number, month: string, paidAt: string, amount = 400) {
  const [invoiceId, paymentId] = [hexId(0x7a00 + n), hexId(0x7b00 + n)];
  await app.insert("invoice", {
    id: invoiceId, company_id: C, invoice_number: `Y-${n}`, lease_id: LEASE.h1, unit_id: UNIT.h1, tenant_id: TENANT.h1, building_id: HODAN, rent_amount: amount, total_amount: amount, balance: amount,
    invoice_date: day(`2026-${month}-01`), due_date: day(`2026-${month}-05`), period_start_date: day(`2026-${month}-01`), period_end_date: day(`2026-${month}-28`), created_at: day(`2026-${month}-01`), updated_at: day("2026-11-20"),
  });
  const prisma = (await import("@/lib/prisma")).default;
  const { recordPaymentInBooks } = await import("@/services/financial/rent-postings.service");
  const { postCashAndBank } = await import("@/services/financial/cash-and-bank-posting.service");
  await prisma.$transaction(async (tx) => {
    const payment = await tx.financialPayment.create({
      data: { id: paymentId, companyId: C, invoiceId, tenantId: TENANT.h1, unitId: UNIT.h1, leaseId: LEASE.h1, amount, billedAmount: amount, allocatedRent: amount, receiptNumber: `Y-${n}`, paymentMonth: `2026-${month}`, paidAt: day(paidAt), accountId: CASH.bank, paymentMethodId: hexId(0x8201), createdAt: day(paidAt) } as never,
    });
    await postCashAndBank(tx, { companyId: C, entries: [{ accountId: CASH.bank, type: "CREDIT", amount }], referenceType: "PAYMENT", referenceId: payment.id });
    await recordPaymentInBooks(tx, { companyId: C, payment: payment as never, allocation: { RENT: amount, SECURITY_DEPOSIT: 0, WATER: 0, ELECTRICITY: 0, WASTE: 0 } });
  });
}
type Card = { perUnit: { unitId: string; activeLeaseId: string | null; rentCollectedYTD: number; outstanding: number; lastPaymentAt: string | null; formerUnit?: true }[]; totals: { rentYTD: number; outstanding: number; overdueCount: number } };
const cardOf = async (app: SaveRouteApp, owner: Actor) => ((await app.request(owner, "GET", "/property-owner/financials")).body as unknown as { data: Card }).data;
/** An Owner's rent this year: the total, the row of H1 (null when there is none), and what the Owner's ledger was credited in all and for H1. */
async function rentOf(app: SaveRouteApp, owner: Actor) {
  const { perUnit, totals } = await cardOf(app, owner);
  const cents = (all: number[]) => Math.round(all.reduce((sum, n) => sum + n, 0) * 100) / 100;
  expect(cents(perUnit.map((u) => u.rentCollectedYTD)), "the rows add up to the total").toBe(totals.rentYTD);
  const entries = (await app.rows()).owner_ledger_transaction.filter((r) => r.owner_id === owner.id && r.type === "RENT_INCOME" && !r.is_deleted);
  const credited = (of: typeof entries) => cents(of.map((r) => Number(r.amount)));
  return { total: totals.rentYTD, h1: perUnit.find((u) => u.unitId === UNIT.h1)?.rentCollectedYTD ?? null, ledger: [credited(entries), credited(entries.filter((r) => r.unit_id === UNIT.h1))] };
}
const own = (app: SaveRouteApp, set: string, where = `id = '${UNIT.h1}'`) => app.raw.$executeRawUnsafe(`UPDATE ownership SET ${set} WHERE ${where}`);
const LUULS_H1 = hexId(0x1b01);
/** Luul's Ownership of H1; Luul also owns B1, whose Tenant paid 70 this year. */
const luulOwns = (app: SaveRouteApp, row: Record<string, unknown>) =>
  app.insert("ownership", { id: LUULS_H1, company_id: C, unit_id: UNIT.h1, owner_id: LUUL.id, person_id: LUUL.id, occupancy_type: "RENTAL", updated_at: day("2026-11-20"), ...row });
/** Luul held H1 to 31 May and Nimco from 1 June; March's rent (400) and July's (400) were paid in their months. */
async function changedHandsInJune(app: SaveRouteApp) {
  await own(app, "is_active = false");
  await luulOwns(app, { owner_share: 10000, start_date: day("2025-01-01"), is_active: true });
  await rentPaid(app, 1, "03", "2026-03-05");
  await own(app, "is_active = false, end_date = '2026-06-01'", `id = '${LUULS_H1}'`);
  await own(app, "is_active = true, start_date = '2026-06-01'");
  await rentPaid(app, 2, "07", "2026-07-05");
}

const rentOfTheYear = [
  {
    // The product refuses joint buyers of a Unit that is let or in Property Management (JOINT_OWNERSHIP_WHILE_IN_PM), so
    // the second Owner is put in the table here. The ledger credits one Owner with a Payment's rent.
    title: "rent this year (a): two Owners of one Unit are each shown what the ledger credited to them",
    async run(app: SaveRouteApp) {
      await own(app, "owner_share = 6000");
      await luulOwns(app, { owner_share: 4000, start_date: day("2026-02-01"), is_active: true });
      await rentPaid(app, 3, "01", "2026-02-05", 100);
      expect({ nimco: await rentOf(app, NIMCO), luul: await rentOf(app, LUUL) }).toEqual({ nimco: { total: 550.5, h1: 550.5, ledger: [550.5, 550.5] }, luul: { total: 170, h1: 100, ledger: [170, 100] } });
    },
  },
  {
    title: "rent this year (b): an Ownership from 1 June: the rent paid from then on",
    async run(app: SaveRouteApp) {
      await changedHandsInJune(app);
      expect(await rentOf(app, NIMCO)).toEqual({ total: 950.5, h1: 950.5, ledger: [950.5, 950.5] });
    },
  },
  {
    title: "rent this year (c): an Ownership to 31 May: the rent paid until then, in a row for the former Unit and in the total",
    async run(app: SaveRouteApp) {
      await changedHandsInJune(app);
      expect(await rentOf(app, LUUL)).toEqual({ total: 470, h1: 400, ledger: [470, 400] });
      const before = await cardOf(app, LUUL);
      expect(before.perUnit.map((u) => [u.unitId, u.formerUnit ?? false])).toEqual([[UNIT.b1, false], [UNIT.h1, true]]);
      expect(before.perUnit[1]).toMatchObject({ activeLeaseId: null, outstanding: 0, lastPaymentAt: "2026-03-05T00:00:00.000Z" });
      expect(before.totals.outstanding).toBe(before.perUnit[0].outstanding);
      // With no Unit now: the former one alone, and nothing owed or overdue from anyone else's.
      await own(app, "is_active = false, end_date = '2026-12-01'", `id = '${UNIT.b1}'`);
      const { perUnit, totals } = await cardOf(app, LUUL);
      expect([perUnit.map((u) => [u.unitId, u.rentCollectedYTD, u.formerUnit]).sort(), totals]).toEqual([[[UNIT.h1, 400, true], [UNIT.b1, 70, true]].sort(), { rentYTD: 470, outstanding: 0, overdueCount: 0 }]);
    },
  },
  {
    title: "rent this year (d): the only Owner of a Unit all the year: all its rent, and none paid in another year",
    async run(app: SaveRouteApp) {
      expect(await rentOf(app, NIMCO)).toEqual({ total: 550.5, h1: 550.5, ledger: [550.5, 550.5] });
      await app.raw.$executeRawUnsafe(`UPDATE financial_payment SET paid_at = '2025-12-31' WHERE id = '${PAYMENT.h1Oct}'`);
      expect(await rentOf(app, NIMCO)).toEqual({ total: 150.5, h1: 150.5, ledger: [550.5, 550.5] });
    },
  },
  {
    title: "rent this year (e): it is the Owner's when the Lease it was paid on has ended",
    async run(app: SaveRouteApp) {
      await app.raw.$executeRawUnsafe(`UPDATE lease SET status = 'TERMINATED' WHERE id = '${LEASE.h1}'`);
      expect(await rentOf(app, NIMCO)).toEqual({ total: 550.5, h1: 550.5, ledger: [550.5, 550.5] });
    },
  },
  {
    title: "rent this year (f): of a Payment refunded in part, the rent that was kept",
    async run(app: SaveRouteApp) {
      const prisma = (await import("@/lib/prisma")).default;
      const { refundPaymentInBooks } = await import("@/services/financial/rent-postings.service");
      const payment = await prisma.financialPayment.findUniqueOrThrow({ where: { id: PAYMENT.h1Oct } });
      await prisma.$transaction((tx) => refundPaymentInBooks(tx, { companyId: C, payment, refundAmount: 100, notes: "A quarter given back", cashDescription: "Refund" }));
      expect(await rentOf(app, NIMCO)).toEqual({ total: 450.5, h1: 450.5, ledger: [450.5, 450.5] });
    },
  },
  {
    title: "rent this year (g): a cancelled Payment, and one refunded whole, are not in it",
    async run(app: SaveRouteApp) {
      const prisma = (await import("@/lib/prisma")).default;
      const { cancelPaymentInBooks, refundPaymentInBooks } = await import("@/services/financial/rent-postings.service");
      const paid = (id: string) => prisma.financialPayment.findUniqueOrThrow({ where: { id } });
      const [october, november] = [await paid(PAYMENT.h1Oct), await paid(PAYMENT.h1Nov)];
      await prisma.$transaction((tx) => refundPaymentInBooks(tx, { companyId: C, payment: october, refundAmount: 400, notes: "All given back", cashDescription: "Refund" }));
      expect(await rentOf(app, NIMCO)).toEqual({ total: 150.5, h1: 150.5, ledger: [150.5, 150.5] });
      await prisma.$transaction((tx) => cancelPaymentInBooks(tx, { companyId: C, payment: november, reason: "Typed twice" }));
      expect(await rentOf(app, NIMCO)).toEqual({ total: 0, h1: 0, ledger: [0, 0] });
    },
  },
  {
    title: "rent this year (h): a Unit taken off the record while the Owner holds it is a former Unit, with its rent of this year only",
    async run(app: SaveRouteApp) {
      const { overdueCount } = (await cardOf(app, NIMCO)).totals;
      await app.raw.$executeRawUnsafe(`UPDATE unit SET is_deleted = true WHERE id = '${UNIT.h1}'`);
      const { perUnit, totals } = await cardOf(app, NIMCO);
      expect(perUnit).toEqual([expect.objectContaining({ unitId: UNIT.h1, formerUnit: true, activeLeaseId: null, rentCollectedYTD: 550.5, outstanding: 0 })]);
      expect(totals).toEqual({ rentYTD: 550.5, outstanding: 0, overdueCount });
      await app.raw.$executeRawUnsafe(`UPDATE financial_payment SET paid_at = '2025-12-31' WHERE unit_id = '${UNIT.h1}'`);
      expect((await cardOf(app, NIMCO)).perUnit).toEqual([]);
    },
  },
  {
    title: "rent this year (i): the day a Payment was paid decides, not the day it was recorded; and only the entries of a rent Payment count",
    async run(app: SaveRouteApp) {
      await app.raw.$executeRawUnsafe(`UPDATE owner_ledger_transaction SET created_at = '2025-12-30' WHERE reference_id = '${PAYMENT.h1Oct}'`);
      expect(await rentOf(app, NIMCO)).toEqual({ total: 550.5, h1: 550.5, ledger: [550.5, 550.5] });
      await app.raw.$executeRawUnsafe(`UPDATE owner_ledger_transaction SET reference_type = 'SOMETHING_ELSE' WHERE reference_id = '${PAYMENT.h1Oct}'`);
      expect((await cardOf(app, NIMCO)).totals.rentYTD).toBe(150.5);
    },
  },
  {
    title: "the Units of the card: those owned now, then the former ones, each by Building and Unit number",
    async run(app: SaveRouteApp) {
      const at = { company_id: C, updated_at: day("2026-11-20") };
      for (const [n, building, number] of [[1, HODAN, "H10"], [2, HODAN, "H9"], [3, BAKARA, "Z1"]] as const) {
        const id = hexId(0x1c00 + n);
        await app.insert("unit", { id, building_id: building, unit_number: number, floor_number: 1, status: "AVAILABLE", ...at });
        await app.insert("ownership", { id, unit_id: id, owner_id: LUUL.id, person_id: LUUL.id, start_date: day("2026-01-01"), is_active: true, occupancy_type: "VACANT", ...at });
      }
      await changedHandsInJune(app);
      expect((await cardOf(app, LUUL)).perUnit.map((u) => (u as unknown as { unitNumber: string }).unitNumber)).toEqual(["B1", "Z1", "H9", "H10", "H1"]);
    },
  },
];

proveReadRoutes({
  name: "owner_portal",
  group: /^GET \/api\/v1\/property-owner(\/|$)/,
  mounts: { "property-owner": { actor: NIMCO } },
  seed: async (app) => {
    await seed(app);
    await app.insert("user", { id: HODO.id, company_id: C, email: HODO.email, name: HODO.name, role: HODO.role, is_active: true, created_at: day("2026-01-02"), updated_at: day("2026-11-20") });
  },
  also: rentOfTheYear,
  reads: { recording: path.join(__dirname, "__recordings__", "owner-portal-reads.json"), cases },
});
