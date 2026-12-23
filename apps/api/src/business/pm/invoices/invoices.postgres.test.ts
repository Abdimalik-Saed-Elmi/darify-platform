/**
 * #222 (P3 M02): PM'S INVOICES ON A REAL POSTGRESQL, through the NestJS controller and the process's REAL client
 * (src/lib/prisma.ts with SUKAAN_DB=postgres), against real tables. A FakePrisma test does not count for a money 2xx.
 *
 *   1. cancel         CANCELLED, balance 0, the journal entry reversed once; refused without a reason.
 *   2. cancel         refused while the Invoice has a Payment: nothing moves.
 *   3. DELETE         409, the row stays, and the next number issued is a new one (owner ruling 8).
 *   4. THE RACES      (src/test-support/pg-race.ts: A held uncommitted until B waits on its row lock)
 *        two cancels: one reversal; a cancel against a payment: the payment stands and the cancel is refused;
 *        two Invoices numbered at once: two numbers.
 *   5. send-reminder  a 2xx through a FAKE at the provider port (hormuud.client sendHormuudSms): no message can leave.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (scripts/suite-shards.js POSTGRES_SUITES). Makes and
 * drops its own schema, `p3_222_invoices_<pid>`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";
import { dropScratchSchema, makeScratchSchema, PG_URL, race, type Raw } from "@/test-support/pg-race";

const sms = vi.hoisted(() => ({ sent: [] as unknown[] }));
vi.mock("@/lib/prisma", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/prisma")>();
  const { observeTransactions } = await import("@/test-support/pg-race");
  return { ...mod, default: observeTransactions(mod.default as object) };
});
vi.mock("@/services/sms/hormuud.client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/sms/hormuud.client")>()),
  sendHormuudSms: vi.fn(async (input: unknown) => {
    sms.sent.push(input);
    return { ResponseCode: "200", Data: { MessageID: "fake-1" } };
  }),
}));

const SCHEMA = `p3_222_invoices_${process.pid}`;
const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
type Answer = { status: number; body: Record<string, unknown> };
type Handler = (req: Request, res: Response) => Promise<unknown>;

let raw: Raw;
let prisma: PrismaClient;
let ids: { company: string; admin: string; unit: string; unit2: string; tenant: string; lease: string; lease2: string; account: string; method: string };

describe.skipIf(!PG_URL)("#222 pm's invoices on a real PostgreSQL", { timeout: 120_000 }, () => {
  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    vi.stubEnv("SMS_CREDENTIALS_KEY", "0".repeat(64));
    vi.resetModules();
    prisma = (await import("@/lib/prisma")).default as unknown as PrismaClient;
  }, 180_000);
  afterAll(async () => {
    if (prisma) await prisma.$disconnect();
    await dropScratchSchema(raw, SCHEMA);
    vi.unstubAllEnvs();
  });

  /** Each test has a Company of its own: one Building, two let Units, the books open since January 2025. */
  beforeEach(async () => {
    sms.sent.length = 0;
    const n = Math.random().toString(36).slice(2, 10);
    const c = await prisma.company.create({ data: { name: `M02 ${n}`, phone: "+252610000000", email: `m02.${n}@example.test`, city: "Mogadishu", country: "SO", timezone: "Africa/Mogadishu", currency: "USD" } as never });
    const admin = await prisma.user.create({ data: { name: "M02 Admin", email: `admin.${n}@example.test`, password: "not-a-login", role: "ADMIN", companyId: c.id } as never });
    const building = await prisma.building.create({ data: { companyId: c.id, name: "M02 Heights" } });
    const tenant = await prisma.tenant.create({ data: { companyId: c.id, displayName: "M02 Tenant", contactPhone: "+252615000001" } });
    const let_ = async (unitNumber: string) => {
      const unit = await prisma.unit.create({ data: { companyId: c.id, buildingId: building.id, unitNumber, floorNumber: 1 } });
      const lease = await prisma.lease.create({ data: { companyId: c.id, unitId: unit.id, status: "ACTIVE", startDate: day(2025, 1, 1), endDate: null, rentAmount: 100, paymentFrequency: "MONTHLY", billingPeriodMonths: 1, securityDeposit: 0, currency: "USD" } });
      await prisma.leaseTenant.create({ data: { leaseId: lease.id, tenantId: tenant.id, role: "PRIMARY", isActive: true, companyId: c.id } as never });
      return [unit.id, lease.id];
    };
    const [unit, lease] = await let_("101");
    const [unit2, lease2] = await let_("102");
    await prisma.booksSettings.create({ data: { companyId: c.id, booksStartDate: day(2025, 1, 1) } });
    const account = await prisma.account.create({ data: { companyId: c.id, name: "M02 Till", type: "CASH", balance: 0 } });
    const method = await prisma.paymentMethod.create({ data: { companyId: c.id, name: "Cash" } });
    const { getOrCreateCompanySettings } = await import("@/utils/company-settings");
    await getOrCreateCompanySettings(c.id);
    ids = { company: c.id, admin: admin.id, unit, unit2, tenant: tenant.id, lease, lease2, account: account.id, method: method.id };
  }, 60_000);

  const call = async (handler: Handler, input: { body?: unknown; params?: Record<string, string> } = {}): Promise<Answer> => {
    const out: Answer = { status: 200, body: {} };
    const res = { status(s: number) { out.status = s; return res; }, json(b: Record<string, unknown>) { out.body = b; return res; } };
    await handler({ user: { id: ids.admin, companyId: ids.company, role: "ADMIN" }, body: input.body ?? {}, params: input.params ?? {}, query: {}, headers: {}, get: () => undefined } as unknown as Request, res as unknown as Response);
    return out;
  };
  const nest = async () => {
    const { InvoicesController } = await import("./presentation/invoices.controller");
    const { ServiceInvoiceRegister } = await import("./infrastructure/service.invoice-register");
    return new InvoicesController(new ServiceInvoiceRegister());
  };
  const cancel = async (invoiceId: string, reason?: string) => { const c = await nest(); return call((q, s) => c.cancelInvoice(q, s), { params: { invoiceId }, body: reason ? { reason } : {} }); };
  const create = async (over: Record<string, unknown> = {}) => {
    const { createInvoice } = await import("@/business/pm/invoices/infrastructure/invoice-write-handlers");
    return call(createInvoice as unknown as Handler, { body: { tenantId: ids.tenant, unitId: ids.unit, leaseId: ids.lease, includeRent: true, rentAmount: 100, rentPeriod: "MONTHLY", dueDate: "2025-03-05", periodStartDate: "2025-03-01", periodEndDate: "2025-03-31", ...over } });
  };
  const invoiced = async () => {
    expect((await create()).status).toBe(201);
    return (await prisma.invoice.findFirstOrThrow({ where: { companyId: ids.company } })).id;
  };
  const pay = async (invoiceId: string, amount = 100) => {
    const { createPayment } = await import("@/business/pm/payments/infrastructure/payment-handlers");
    return call(createPayment as unknown as Handler, { body: { invoiceId, tenantId: ids.tenant, unitId: ids.unit, amount, paymentMethodId: ids.method, accountId: ids.account, paymentMonth: "2025-03", paidAt: "2025-03-10T09:00:00.000Z" } });
  };
  const invoice = (id: string) => prisma.invoice.findUniqueOrThrow({ where: { id }, select: { status: true, paidAmount: true, balance: true } });
  const entries = (sourceId: string) => prisma.journalEntry.findMany({ where: { companyId: ids.company, sourceId }, orderBy: { createdAt: "asc" }, select: { totalAmount: true, reversedAt: true, reversalOfId: true } });
  const till = async () => (await prisma.account.findUniqueOrThrow({ where: { id: ids.account } })).balance;

  it("1. cancel: CANCELLED with balance 0 and its journal entry reversed; no reason is refused first", async () => {
    const id = await invoiced();
    expect(await cancel(id)).toMatchObject({ status: 400, body: { code: "REASON_REQUIRED" } });
    expect(await invoice(id)).toEqual({ status: "OVERDUE", paidAmount: 0, balance: 100 });
    expect((await cancel(id, "wrong tenant")).status).toBe(200);
    expect(await invoice(id)).toEqual({ status: "CANCELLED", paidAmount: 0, balance: 0 });
    const e = await entries(id);
    expect(e.map((x) => [x.totalAmount, !!x.reversedAt, !!x.reversalOfId])).toEqual([[100, true, false], [100, false, true]]);
  });

  it("2. cancel is refused while the Invoice has a Payment, and nothing moves", async () => {
    const id = await invoiced();
    expect((await pay(id, 40)).status).toBe(201);
    const before = await invoice(id);
    expect((await cancel(id, "wrong tenant")).status).toBe(400);
    expect(await invoice(id)).toEqual(before);
    expect((await entries(id)).filter((x) => x.reversalOfId)).toHaveLength(0);
    expect(await till()).toBe(40);
  });

  it("3. DELETE never deletes, and the number is not issued again", async () => {
    const id = await invoiced();
    const c = await nest();
    expect(await call((q, s) => c.deleteInvoice(q, s), { params: { invoiceId: id } })).toMatchObject({ status: 409, body: { code: "INVOICE_DELETE_NOT_ALLOWED" } });
    // A deleted row as an older version left one: its number stays taken.
    await prisma.invoice.update({ where: { id }, data: { isDeleted: true } });
    expect((await create()).status).toBe(201);
    const numbers = (await prisma.invoice.findMany({ where: { companyId: ids.company }, select: { invoiceNumber: true } })).map((i) => i.invoiceNumber);
    expect(numbers).toHaveLength(2);
    expect(new Set(numbers).size).toBe(2);
  });

  it("4a. two cancels at once reverse the journal entry once", async () => {
    const id = await invoiced();
    const out = await race(raw, SCHEMA, () => cancel(id, "first"), () => cancel(id, "second"));
    expect(out.a.ok && out.a.value.status).toBe(200);
    expect(out.attempts.B).toBeGreaterThan(1);
    expect((await entries(id)).filter((x) => x.reversalOfId)).toHaveLength(1);
    expect(await invoice(id)).toEqual({ status: "CANCELLED", paidAmount: 0, balance: 0 });
  });

  it("4b. a cancel that waits on an uncommitted Payment is re-run and refused: the money stands", async () => {
    const id = await invoiced();
    const out = await race(raw, SCHEMA, () => pay(id), () => cancel(id, "wrong tenant"));
    expect(out.a.ok && out.a.value.status).toBe(201);
    expect(out.b.ok && out.b.value.status).toBe(400);
    expect(out.attempts.B).toBeGreaterThan(1);
    expect(await invoice(id)).toEqual({ status: "PAID", paidAmount: 100, balance: 0 });
    expect(await till()).toBe(100);
  });

  it("4c. two Invoices numbered at once take two numbers", async () => {
    const out = await race(raw, SCHEMA, () => create(), () => create({ unitId: ids.unit2, leaseId: ids.lease2 }));
    expect([out.a.ok && out.a.value.status, out.b.ok && out.b.value.status]).toEqual([201, 201]);
    const numbers = (await prisma.invoice.findMany({ where: { companyId: ids.company }, select: { invoiceNumber: true } })).map((i) => i.invoiceNumber);
    expect(new Set(numbers).size).toBe(2);
  });

  it("5. send-reminder by SMS: 200 through the fake provider, one InvoiceReminder; a cancelled Invoice is refused", async () => {
    const { encryptSmsSecret } = await import("@/utils/sms-credentials-crypto");
    await prisma.companySmsSettings.create({ data: { companyId: ids.company, username: "fake", apiPasswordEncrypted: encryptSmsSecret("fake"), senderId: "M02" } as never });
    const id = await invoiced();
    const c = await nest();
    const remind = () => call((q, s) => c.sendInvoiceReminder(q, s), { params: { invoiceId: id }, body: { channels: ["sms"], attachPdf: false } });
    expect(await remind()).toMatchObject({ status: 200, body: { success: true } });
    expect(sms.sent).toHaveLength(1);
    expect(await prisma.invoiceReminder.count({ where: { invoiceId: id } })).toBe(1);
    expect((await cancel(id, "wrong tenant")).status).toBe(200);
    expect((await remind()).status).toBe(400);
    expect(sms.sent).toHaveLength(1);
  });
});
