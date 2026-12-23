/**
 * A PAYMENT IS IN CENTS, AND A BALANCE IN CENTS DECIDES WHETHER AN INVOICE IS SETTLED. The same cases on both
 * engines: payment-cents.postgres.test.ts and payment-cents.mongo.test.ts each give this module their real client.
 *
 * 1. A money amount typed with more than two decimals is refused 400 before anything is written, on every payment
 *    entry route: a Payment (one and bulk), a WaafiPay invoice payment (tenant portal and staff), and the deposit
 *    settlement at move-out - and by the services those routes call, which a job or an import reaches without a
 *    route. 499.995 would otherwise settle a balance of 500.00.
 * 2. A balance stored earlier with a floating-point tail (1e-13 here, seeded directly) reads as settled: WaafiPay
 *    asks nothing, the overdue job leaves it alone, the tenant portal keeps showing it as history, and the bulk run
 *    offers no back rent for a schedule paid to the cent.
 *
 * Each wrapper mocks two seams (see there): WaafiPay's credentials and provider call, and the handover rule the
 * tenant portal asks (so a settled Invoice of a pre-handover period is what is being shown). Due dates are in 2025.
 * Synthetic data only.
 */
import { beforeAll, beforeEach, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";

export type PaymentCentsEngine = { name: "postgres" | "mongo"; prisma: PrismaClient };

/** What the wrappers' WaafiPay mock records: every charge started with the provider. */
export const waafiPurchases: Array<{ amount: number; referenceId: string }> = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Answer = { status: number; body: Record<string, any> };
type Handler = (req: never, res: never) => Promise<unknown>;
const day = (m: number, d: number) => new Date(Date.UTC(2025, m - 1, d));
const TAIL = 1e-13;

export function paymentCentsCases(engine: () => PaymentCentsEngine): void {
  const db = () => engine().prisma;
  let n = 0;
  let ids: {
    company: string; admin: string; tenantUser: string; building: string; tenant: string; account: string; method: string; unit: string; lease: string;
  };

  beforeAll(async () => {
    (await import("@/routes/books-module-ports")).registerBooksModulePorts();
  }, 120_000);

  beforeEach(async () => {
    waafiPurchases.length = 0;
    const tag = `${process.pid}.${++n}`;
    const p = db();
    const company = (await p.company.create({ data: { name: "Cents Pay Homes (invented)", phone: "+252610000000", email: `centspay.${tag}@example.test`, country: "Somalia", city: "Mogadishu", currency: "USD", timezone: "UTC" } })).id;
    const admin = (await p.user.create({ data: { name: "Cents Admin", email: `centspay.admin.${tag}@example.test`, password: "not-a-login", role: "ADMIN", companyId: company } as never })).id;
    const tenantUser = (await p.user.create({ data: { name: "Cents Tenant", email: `centspay.tenant.${tag}@example.test`, password: "not-a-login", role: "TENANT", companyId: company } as never })).id;
    const building = (await p.building.create({ data: { companyId: company, name: "Cents Court" } })).id;
    const tenant = (await p.tenant.create({ data: { companyId: company, displayName: "Cents Tenant", contactPhone: "+252615550000", userId: tenantUser } as never })).id;
    await p.booksSettings.create({ data: { companyId: company, booksStartDate: day(1, 1) } });
    await (await import("@/services/books/books.service")).ensureChartOfAccounts(p as never, company);
    const account = (await p.account.create({ data: { companyId: company, name: "Till", type: "MOBILE_MONEY", balance: 0, bookRef: null } })).id;
    const method = (await p.paymentMethod.create({ data: { companyId: company, name: "Cash" } })).id;
    await (await import("@/utils/company-settings")).getOrCreateCompanySettings(company);
    const unit = (await p.unit.create({ data: { companyId: company, buildingId: building, unitNumber: "201", floorNumber: 2 } })).id;
    const lease = (await p.lease.create({ data: { companyId: company, unitId: unit, status: "ACTIVE", startDate: day(2, 1), endDate: null, rentAmount: 291.67, paymentFrequency: "MONTHLY", billingPeriodMonths: 1, securityDeposit: 500, currency: "USD" } })).id;
    await p.leaseTenant.create({ data: { leaseId: lease, tenantId: tenant, role: "PRIMARY", isActive: true, ...(engine().name === "postgres" ? { companyId: company } : {}) } as never });
    ids = { company, admin, tenantUser, building, tenant, account, method, unit, lease };
  }, 60_000);

  const call = async (handler: Handler, body: unknown, params: Record<string, string> = {}, user?: { id: string; role: string }): Promise<Answer> => {
    const out: Answer = { status: 200, body: {} };
    const res = { status(s: number) { out.status = s; return res; }, json(b: Record<string, unknown>) { out.body = b; return res; } };
    const who = user ?? { id: ids.admin, role: "ADMIN" };
    await handler({ user: { ...who, companyId: ids.company }, body, params, query: {}, headers: {}, get: () => undefined } as never, res as never);
    return out;
  };
  const payments = async () => (await import("@/business/pm/payments/infrastructure/payment-handlers")) as unknown as Record<string, Handler>;
  const waafiAdmin = async () => (await import("@/controller/admin/financial/WaafiPayInvoiceController")) as unknown as Record<string, Handler>;
  const tenantPortal = async () => (await import("@/controller/tenant/TenantInvoiceController")) as unknown as Record<string, Handler>;
  const leases = async () => (await import("@/controller/admin/lease/LeaseController")) as unknown as Record<string, Handler>;
  const asTenant = () => ({ id: ids.tenantUser, role: "TENANT" });

  let invoiceNo = 0;
  /** An Invoice seeded as stored, balance included: what an earlier version of the code may have left behind. */
  const seedInvoice = async (fields: { status: string; totalAmount: number; paidAmount: number; balance: number; month?: number }): Promise<string> => {
    const m = fields.month ?? 3;
    const created = await db().invoice.create({
      data: {
        companyId: ids.company, tenantId: ids.tenant, unitId: ids.unit, leaseId: ids.lease, buildingId: ids.building,
        invoiceNumber: `INV-25-C${String(++invoiceNo).padStart(5, "0")}`, rentAmount: fields.totalAmount, includesSecurityDeposit: false,
        totalAmount: fields.totalAmount, paidAmount: fields.paidAmount, balance: fields.balance, status: fields.status,
        dueDate: day(m, 5), periodStartDate: day(m, 1), periodEndDate: day(m, 28), allowWaafiPay: true,
      } as never,
    });
    return created.id;
  };
  const payBody = (invoiceId: string, amount: unknown) => ({
    invoiceId, tenantId: ids.tenant, unitId: ids.unit, amount, paymentMethodId: ids.method, accountId: ids.account, paymentMonth: "2025-03", paidAt: "2025-03-10T09:00:00.000Z",
  });
  /** Nothing was written: no Payment, no Journal Entry, the Invoice and the Till as they were. */
  const expectNothingWritten = async (invoiceId: string, before: { balance: number; paidAmount: number; status: string }) => {
    expect(await db().financialPayment.count({ where: { companyId: ids.company } })).toBe(0);
    expect(await db().waafiPayTransaction.count({ where: { companyId: ids.company } })).toBe(0);
    expect(await db().journalEntry.count({ where: { companyId: ids.company } })).toBe(0);
    expect(await db().invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { balance: true, paidAmount: true, status: true } })).toEqual(before);
    expect((await db().account.findUniqueOrThrow({ where: { id: ids.account } })).balance).toBe(0);
    expect(waafiPurchases).toEqual([]);
  };
  const OPEN_500 = { status: "OVERDUE", totalAmount: 500, paidAmount: 0, balance: 500 };
  const twoDecimalsRefusal = (field: unknown) => expect(JSON.stringify(field)).toMatch(/at most two decimals/);

  // ---- 1. a money amount with more than two decimals is refused, and nothing is written -----------------------------

  it("a Payment of 499.995 is refused 400 with words, and nothing is written", async () => {
    const id = await seedInvoice(OPEN_500);
    const answer = await call((await payments()).createPayment, payBody(id, 499.995));
    expect(answer.status, JSON.stringify(answer.body)).toBe(400);
    twoDecimalsRefusal(answer.body.error?.amount);
    await expectNothingWritten(id, { balance: 500, paidAmount: 0, status: "OVERDUE" });
  });

  it("a Payment of \"499.995\" typed as text is refused the same way", async () => {
    const id = await seedInvoice(OPEN_500);
    const answer = await call((await payments()).createPayment, payBody(id, "499.995"));
    expect(answer.status, JSON.stringify(answer.body)).toBe(400);
    twoDecimalsRefusal(answer.body.error?.amount);
    await expectNothingWritten(id, { balance: 500, paidAmount: 0, status: "OVERDUE" });
  });

  it("a bulk recording with one Payment of 499.995 is refused 400, and nothing is written", async () => {
    const id = await seedInvoice(OPEN_500);
    const answer = await call((await payments()).createBulkPayments, { payments: [payBody(id, 499.995)] });
    expect(answer.status, JSON.stringify(answer.body)).toBe(400);
    twoDecimalsRefusal(answer.body.error);
    await expectNothingWritten(id, { balance: 500, paidAmount: 0, status: "OVERDUE" });
  });

  it("a Payment of 499.99 is still recorded (the rule refuses a third decimal, not a cent)", async () => {
    const id = await seedInvoice(OPEN_500);
    const answer = await call((await payments()).createPayment, payBody(id, 499.99));
    expect(answer.status, JSON.stringify(answer.body)).toBe(201);
    expect(await db().invoice.findUniqueOrThrow({ where: { id }, select: { balance: true, status: true } })).toEqual({ balance: 0.01, status: "PARTIALLY_PAID" });
  });

  it("a WaafiPay payment of 499.995 is refused 400 on the tenant portal and on the staff route, and no charge starts", async () => {
    const id = await seedInvoice(OPEN_500);
    const tenant = await call((await tenantPortal()).payTenantInvoiceWaafi, { phone: "615550000", amount: 499.995 }, { invoiceId: id }, asTenant());
    expect(tenant.status, JSON.stringify(tenant.body)).toBe(400);
    twoDecimalsRefusal(tenant.body.error?.amount);
    const staff = await call((await waafiAdmin()).adminPayInvoiceWaafi, { phone: "615550000", amount: 499.995 }, { invoiceId: id });
    expect(staff.status, JSON.stringify(staff.body)).toBe(400);
    twoDecimalsRefusal(staff.body.error?.amount);
    await expectNothingWritten(id, { balance: 500, paidAmount: 0, status: "OVERDUE" });
  });

  it("the WaafiPay service itself refuses 499.995 (a caller with no route), and no charge starts", async () => {
    const id = await seedInvoice(OPEN_500);
    const { initiateInvoiceWaafiPayment } = await import("@/services/financial/waafi-invoice-payment.service");
    await expect(
      initiateInvoiceWaafiPayment({ companyId: ids.company, invoiceId: id, tenantId: ids.tenant, phone: "615550000", amount: 499.995, fromTenantPortal: true }),
    ).rejects.toMatchObject({ code: "INVALID_AMOUNT", statusCode: 400, message: expect.stringMatching(/at most two decimals/) });
    await expectNothingWritten(id, { balance: 500, paidAmount: 0, status: "OVERDUE" });
  });

  it("a move-out deduction of 100.005 is refused 400, and the Lease is not terminated", async () => {
    const answer = await call((await leases()).processLeaseTermination, {
      terminationDate: "2025-03-31", moveOutDate: "2025-03-31", terminationReason: "Moving away", depositDeductionDamages: 100.005,
    }, { leaseId: ids.lease });
    expect(answer.status, JSON.stringify(answer.body)).toBe(400);
    twoDecimalsRefusal(answer.body.error?.depositDeductionDamages);
    expect((await db().lease.findUniqueOrThrow({ where: { id: ids.lease } })).status).toBe("ACTIVE");
    expect(await db().journalEntry.count({ where: { companyId: ids.company } })).toBe(0);
  });

  it("the deposit settlement service itself refuses a deduction of 100.005 (a caller with no route)", async () => {
    const { planDepositSettlement } = await import("@/services/financial/deposit-settlement.service");
    await expect(planDepositSettlement({ companyId: ids.company, leaseId: ids.lease, damages: 100.005 })).rejects.toThrow(/at most two decimals/);
  });

  // ---- 2. a balance stored with a float tail is settled -----------------------------------------------------------

  it("WaafiPay reads a balance of 1e-13 as nothing owed: NO_BALANCE, and no charge starts", async () => {
    const id = await seedInvoice({ status: "PARTIALLY_PAID", totalAmount: 291.67, paidAmount: 291.67, balance: TAIL });
    const { initiateInvoiceWaafiPayment } = await import("@/services/financial/waafi-invoice-payment.service");
    await expect(
      initiateInvoiceWaafiPayment({ companyId: ids.company, invoiceId: id, tenantId: ids.tenant, phone: "615550000", fromTenantPortal: true }),
    ).rejects.toMatchObject({ code: "NO_BALANCE" });
    expect(waafiPurchases).toEqual([]);
    expect(await db().waafiPayTransaction.count({ where: { companyId: ids.company } })).toBe(0);
  });

  it("the overdue job leaves a PENDING Invoice with a balance of 1e-13 PENDING (no overdue, no reminder)", async () => {
    const tail = await seedInvoice({ status: "PENDING", totalAmount: 291.67, paidAmount: 291.67, balance: TAIL });
    const owed = await seedInvoice({ status: "PENDING", totalAmount: 291.67, paidAmount: 0, balance: 291.67, month: 4 });
    const { runRentOverdueJob } = await import("@/services/jobs/rent-overdue.job");
    await runRentOverdueJob({ companyId: ids.company });
    const status = async (id: string) => (await db().invoice.findUniqueOrThrow({ where: { id } })).status;
    expect(await status(tail)).toBe("PENDING");
    expect(await status(owed)).toBe("OVERDUE"); // the control: the job did run
  });

  it("the tenant portal keeps a settled Invoice (balance 1e-13) of a pre-handover period in the tenant's list", async () => {
    const tail = await seedInvoice({ status: "PARTIALLY_PAID", totalAmount: 291.67, paidAmount: 291.67, balance: TAIL });
    const owed = await seedInvoice({ status: "PENDING", totalAmount: 291.67, paidAmount: 0, balance: 291.67, month: 4 });
    const listed = await call((await tenantPortal()).listTenantInvoices, {}, {}, asTenant());
    expect(listed.status, JSON.stringify(listed.body)).toBe(200);
    const shown = (listed.body.data as Array<{ id: string }>).map((i) => i.id);
    expect(shown).toContain(tail);
    expect(shown).not.toContain(owed); // the control: an Invoice still owed for that period is hidden
    const one = await call((await tenantPortal()).getTenantInvoice, {}, { invoiceId: tail }, asTenant());
    expect(one.status, JSON.stringify(one.body)).toBe(200);
  });

  it("the bulk run offers no back rent for a schedule paid to the cent but stored 1e-13 short", async () => {
    await db().rentSchedule.create({
      data: { companyId: ids.company, leaseId: ids.lease, periodStartDate: day(2, 1), periodEndDate: day(2, 28), dueDate: day(2, 5), expectedAmount: 291.67, paidAmount: 291.67 - TAIL, status: "PARTIALLY_PAID" } as never,
    });
    expect((await db().rentSchedule.findFirstOrThrow({ where: { leaseId: ids.lease } })).paidAmount).toBeLessThan(291.67);
    const { getBulkInvoicePreview } = await import("@/services/financial/bulk-invoice-generate.service");
    const preview = await getBulkInvoicePreview(ids.company, day(3, 1), day(3, 31));
    const row = preview.rows.find((r) => r.leaseId === ids.lease);
    expect(row, JSON.stringify(preview.rows)).toBeDefined();
    expect(row!.arrears).toEqual([]);
    expect(row!.arrearsTotal).toBe(0);
  });
}
