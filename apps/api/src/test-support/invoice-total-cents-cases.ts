/**
 * AN INVOICE TOTAL IS STORED IN CENTS, AND AN INVOICE PAID IN FULL IS PAID. The same cases on both engines:
 * invoice-total-cents.postgres.test.ts and invoice-total-cents.mongo.test.ts each give this module their real client.
 *
 * 500 + 291.67 is 791.6700000000001 in floating point. An Invoice whose total was summed that way and stored as it
 * came read a full payment of 791.67 as part of it, and stayed PARTIALLY_PAID with a balance of 0.
 * Due dates are in 2025, so an unpaid Invoice here reads OVERDUE. Synthetic data only.
 */
import { beforeAll, beforeEach, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";

export type CentsEngine = { name: "postgres" | "mongo"; prisma: PrismaClient };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Answer = { status: number; body: Record<string, any> };
type Handler = (req: never, res: never) => Promise<unknown>;
const day = (m: number, d: number) => new Date(Date.UTC(2025, m - 1, d));

export function invoiceTotalCentsCases(engine: () => CentsEngine): void {
  const db = () => engine().prisma;
  let n = 0;
  let ids: { company: string; admin: string; building: string; tenant: string; account: string; method: string; unit: string; lease: string };

  beforeAll(async () => {
    (await import("@/routes/books-module-ports")).registerBooksModulePorts();
  }, 120_000);

  beforeEach(async () => {
    const tag = `${process.pid}.${++n}`;
    const p = db();
    const company = (await p.company.create({ data: { name: "Cents Homes (invented)", phone: "+252610000000", email: `cents.${tag}@example.test`, country: "Somalia", city: "Mogadishu", currency: "USD", timezone: "UTC" } })).id;
    const admin = (await p.user.create({ data: { name: "Cents Admin", email: `cents.admin.${tag}@example.test`, password: "not-a-login", role: "ADMIN", companyId: company } as never })).id;
    const building = (await p.building.create({ data: { companyId: company, name: "Cents Heights" } })).id;
    const tenant = (await p.tenant.create({ data: { companyId: company, displayName: "Cents Tenant" } })).id;
    await p.booksSettings.create({ data: { companyId: company, booksStartDate: day(1, 1) } });
    await (await import("@/services/books/books.service")).ensureChartOfAccounts(p as never, company);
    const account = (await p.account.create({ data: { companyId: company, name: "Till", type: "MOBILE_MONEY", balance: 0, bookRef: null } })).id;
    const method = (await p.paymentMethod.create({ data: { companyId: company, name: "Cash" } })).id;
    await (await import("@/utils/company-settings")).getOrCreateCompanySettings(company);
    const unit = (await p.unit.create({ data: { companyId: company, buildingId: building, unitNumber: "101", floorNumber: 1 } })).id;
    const lease = (await p.lease.create({ data: { companyId: company, unitId: unit, status: "ACTIVE", startDate: day(1, 1), endDate: null, rentAmount: 291.67, paymentFrequency: "MONTHLY", billingPeriodMonths: 1, securityDeposit: 500, currency: "USD" } })).id;
    await p.leaseTenant.create({ data: { leaseId: lease, tenantId: tenant, role: "PRIMARY", isActive: true, ...(engine().name === "postgres" ? { companyId: company } : {}) } as never });
    ids = { company, admin, building, tenant, account, method, unit, lease };
  }, 60_000);

  const call = async (handler: Handler, body: unknown, params: Record<string, string> = {}): Promise<Answer> => {
    const out: Answer = { status: 200, body: {} };
    const res = { status(s: number) { out.status = s; return res; }, json(b: Record<string, unknown>) { out.body = b; return res; } };
    await handler({ user: { id: ids.admin, companyId: ids.company, role: "ADMIN" }, body, params, query: {}, headers: {}, get: () => undefined } as never, res as never);
    return out;
  };
  const invoices = async () => (await import("@/business/pm/invoices/infrastructure/invoice-write-handlers")) as unknown as Record<string, Handler>;
  const payments = async () => (await import("@/business/pm/payments/infrastructure/payment-handlers")) as unknown as Record<string, Handler>;
  const create = async (more: Record<string, unknown>): Promise<string> => {
    const made = await call((await invoices()).createInvoice, { tenantId: ids.tenant, unitId: ids.unit, leaseId: ids.lease, rentPeriod: "MONTHLY", dueDate: "2025-03-05", periodStartDate: "2025-03-01", periodEndDate: "2025-03-31", ...more });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    return made.body.data.id;
  };
  const edit = async (invoiceId: string, body: object) => call((await invoices()).updateInvoice, body, { invoiceId });
  const pay = async (invoiceId: string, amount: number) =>
    call((await payments()).createPayment, { invoiceId, tenantId: ids.tenant, unitId: ids.unit, amount, paymentMethodId: ids.method, accountId: ids.account, paymentMonth: "2025-03", paidAt: "2025-03-10T09:00:00.000Z" });
  const invoice = (id: string) =>
    db().invoice.findUniqueOrThrow({ where: { id }, select: { status: true, totalAmount: true, rentAmount: true, securityDepositAmount: true, paidAmount: true, balance: true } });

  it("a deposit Invoice edited to add a rent line stores 791.67, and a payment of 791.67 leaves it PAID", async () => {
    const id = await create({ includeRent: false, includeSecurityDeposit: true });
    expect(await invoice(id)).toMatchObject({ totalAmount: 500, securityDepositAmount: 500 });

    const edited = await edit(id, { includeRent: true, rentAmount: 291.67 });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect(await invoice(id)).toEqual({ status: "OVERDUE", totalAmount: 791.67, rentAmount: 291.67, securityDepositAmount: 500, paidAmount: 0, balance: 791.67 });

    const paid = await pay(id, 791.67);
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    expect(await invoice(id)).toEqual({ status: "PAID", totalAmount: 791.67, rentAmount: 291.67, securityDepositAmount: 500, paidAmount: 791.67, balance: 0 });
  });

  it("an edit after a part payment stores the total in cents, and the rest of it leaves the Invoice PAID", async () => {
    const id = await create({ includeRent: true, rentAmount: 300, includeSecurityDeposit: true });
    expect((await pay(id, 100)).status).toBe(201);

    const edited = await edit(id, { rentAmount: 291.67 });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect(await invoice(id)).toEqual({ status: "PARTIALLY_PAID", totalAmount: 791.67, rentAmount: 291.67, securityDepositAmount: 500, paidAmount: 100, balance: 691.67 });

    expect((await pay(id, 691.67)).status).toBe(201);
    expect(await invoice(id)).toEqual({ status: "PAID", totalAmount: 791.67, rentAmount: 291.67, securityDepositAmount: 500, paidAmount: 791.67, balance: 0 });
  });

  it("an Invoice raised with rent and deposit together stores 791.67, and a payment of 791.67 leaves it PAID", async () => {
    const id = await create({ includeRent: true, rentAmount: 291.67, includeSecurityDeposit: true });
    expect(await invoice(id)).toMatchObject({ status: "OVERDUE", totalAmount: 791.67 });
    expect((await pay(id, 791.67)).status).toBe(201);
    expect(await invoice(id)).toMatchObject({ status: "PAID", totalAmount: 791.67, paidAmount: 791.67, balance: 0 });
  });
}
