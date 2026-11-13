import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Brief 17, P2-1 slice 7, R9-26 (a): the books' payment-rail row
 * (`WaafiPayTransaction`) no longer declares a relation to pm's Invoice or
 * Tenant. It keeps the three ids (`invoiceId`, `tenantId`,
 * `financialPaymentId`) as opaque values, and pm reads its own Invoice by id
 * where it used to `include: { invoice }` on the row.
 *
 * Pinned here, on the paths that record or reverse a gateway Payment:
 * - finalize records the Payment from the Invoice read by id (the same Unit,
 *   Lease, billed amount, period), and refuses a row whose Invoice is gone or
 *   deleted as INVOICE_NOT_FOUND, with nothing recorded;
 * - the status endpoints' answer still carries `invoice` with its six fields,
 *   read fresh after a finalize;
 * - the refund webhook still finds its transaction by reference, by the
 *   provider's transaction id, and by amount, and reverses the Payment.
 *
 * The global prisma client is an in-memory FakePrisma built from the real
 * schema, so a relation that no longer exists cannot be included by accident.
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));

vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));
vi.mock("@/services/rent-schedule.service", () => ({ syncRentScheduleFromInvoice: async () => undefined }));

import { FakePrisma } from "@/test-support/fake-prisma";
import {
  finalizeWaafiPayTransaction,
  getWaafiPayTransactionStatus,
  handleWaafiPayHppWebhook,
} from "./waafi-invoice-payment.service";

const C = "000000000000000000000c01";
const INV = "000000000000000000000101";
const TEN = "000000000000000000000201";
const ACC = "000000000000000000000301";
const UNIT = "000000000000000000000401";
const LEASE = "000000000000000000000501";
const GONE = "000000000000000000000999";
const approved = (referenceId: string) => ({ responseCode: "2001", responseMsg: "Payment approved", params: { referenceId, state: "APPROVED", transactionId: "WP-1" } });

function setup(opts: { status?: string; invoiceId?: string; invoiceDeleted?: boolean; rawResponse?: unknown } = {}) {
  const db = new FakePrisma({ schema: true });
  h.db = db;
  db.seed("company", { id: C, name: "Co", currency: "USD", email: "c@x", phone: "1", country: "SO", city: "M", businessType: "PROPERTY_MANAGEMENT" });
  db.seed("account", { id: ACC, companyId: C, name: "EVC", code: "EVC", type: "MOBILE_MONEY", balance: 0, isDeleted: false, isActive: true });
  db.seed("invoice", {
    id: INV, companyId: C, invoiceNumber: "INV-25-0001", tenantId: TEN, unitId: UNIT, buildingId: "b1", leaseId: LEASE,
    totalAmount: 300, rentAmount: 300, securityDepositAmount: null, includesSecurityDeposit: false,
    waterAmount: null, electricityAmount: null, wasteAmount: null, paidAmount: 0, balance: 300, status: "PENDING",
    dueDate: new Date("2025-03-05T00:00:00Z"), invoiceDate: new Date("2025-03-01T00:00:00Z"),
    periodStartDate: new Date("2025-03-01T00:00:00Z"), periodEndDate: new Date("2025-03-31T00:00:00Z"), isDeleted: opts.invoiceDeleted ?? false,
  });
  db.seed("waafiPayTransaction", {
    referenceId: "REF1", amount: 100, currency: "USD", phone: "616", status: opts.status ?? "PROCESSING",
    companyId: C, invoiceId: opts.invoiceId ?? INV, tenantId: TEN, rawResponse: opts.rawResponse ?? null, updatedAt: new Date(),
  });
  return db;
}

const payments = () => h.db.all("financialPayment").filter((p) => p.gatewayReference === "REF1");
const txRow = () => h.db.all("waafiPayTransaction").find((t) => t.referenceId === "REF1")!;
const invoiceRow = () => h.db.all("invoice").find((i) => i.id === INV)!;
const balance = () => h.db.all("account").find((a) => a.id === ACC)!.balance;

beforeEach(() => setup());

describe("R9-26: finalize reads pm's Invoice by the id on the rail row", () => {
  it("records the Payment with the Invoice's Unit, Lease, billed amount and period, and the row's Invoice, Tenant and amount", async () => {
    const out = await finalizeWaafiPayTransaction("REF1", approved("REF1"));
    expect(out).toMatchObject({ status: "COMPLETED", alreadyCompleted: false });
    expect(payments()).toHaveLength(1);
    expect(payments()[0]).toMatchObject({
      companyId: C,
      invoiceId: INV,
      tenantId: TEN,
      unitId: UNIT,
      leaseId: LEASE,
      amount: 100,
      billedAmount: 300,
      paymentPeriod: "2025-03-01 – 2025-03-31",
      gatewayReference: "REF1",
      accountId: ACC,
    });
    expect(txRow()).toMatchObject({ status: "COMPLETED", financialPaymentId: payments()[0].id, invoiceId: INV, tenantId: TEN });
    expect(invoiceRow()).toMatchObject({ paidAmount: 100, balance: 200 });
    expect(balance()).toBe(100);
  });

  it("a row whose Invoice no longer exists is refused as INVOICE_NOT_FOUND and nothing is recorded", async () => {
    setup({ invoiceId: GONE });
    await expect(finalizeWaafiPayTransaction("REF1", approved("REF1"))).rejects.toMatchObject({ code: "INVOICE_NOT_FOUND", statusCode: 404 });
    expect(payments()).toHaveLength(0);
    expect(balance()).toBe(0);
    expect(txRow().status).toBe("PROCESSING");
  });

  it("a row whose Invoice is deleted is refused the same way", async () => {
    setup({ invoiceDeleted: true });
    await expect(finalizeWaafiPayTransaction("REF1", approved("REF1"))).rejects.toMatchObject({ code: "INVOICE_NOT_FOUND" });
    expect(payments()).toHaveLength(0);
    expect(balance()).toBe(0);
  });

  it("an unknown reference is still NOT_FOUND, before any Invoice is read", async () => {
    await expect(finalizeWaafiPayTransaction("NO-SUCH-REF", approved("NO-SUCH-REF"))).rejects.toMatchObject({ code: "NOT_FOUND", statusCode: 404 });
  });
});

describe("R9-26: the status answer still carries the Invoice's six fields", () => {
  const SIX = ["id", "invoiceNumber", "balance", "status", "totalAmount", "paidAmount"];

  it("a transaction that ended without payment: the row's own fields and `invoice` as the Invoice stands", async () => {
    setup({ status: "FAILED" });
    const tx = await getWaafiPayTransactionStatus("REF1");
    expect(tx).toMatchObject({ referenceId: "REF1", status: "FAILED", companyId: C, invoiceId: INV, tenantId: TEN, amount: 100 });
    expect(tx!.invoice).toMatchObject({ id: INV, invoiceNumber: "INV-25-0001", balance: 300, status: "PENDING", totalAmount: 300, paidAmount: 0 });
    for (const key of SIX) expect(tx!.invoice).toHaveProperty(key);
  });

  it("an in-flight transaction holding an approval is finalized by the poll, and `invoice` is read again afterwards", async () => {
    setup({ rawResponse: approved("REF1") });
    const tx = await getWaafiPayTransactionStatus("REF1");
    expect(payments()).toHaveLength(1);
    expect(tx).toMatchObject({ status: "COMPLETED", financialPaymentId: payments()[0].id });
    expect(tx!.invoice).toMatchObject({ id: INV, balance: 200, paidAmount: 100 });
  });

  it("an unknown reference is null", async () => {
    expect(await getWaafiPayTransactionStatus("NO-SUCH-REF")).toBeNull();
  });

  it("a row whose Invoice is gone answers with `invoice: null` instead of failing the read", async () => {
    setup({ status: "FAILED", invoiceId: GONE });
    const tx = await getWaafiPayTransactionStatus("REF1");
    expect(tx).toMatchObject({ referenceId: "REF1", status: "FAILED" });
    expect(tx!.invoice).toBeNull();
  });
});

describe("R9-26: the refund webhook still finds its transaction without the Invoice on the row", () => {
  const refund = (payment: Record<string, unknown>) => ({
    companyId: C,
    payload: { event: "refund", merchant_uid: "M", payment } as never,
    rawPayload: {} as never,
  });

  beforeEach(async () => {
    await finalizeWaafiPayTransaction("REF1", approved("REF1"));
    expect(payments()).toHaveLength(1);
  });

  it("by its reference: a declined refund names the transaction and changes nothing", async () => {
    const out = await handleWaafiPayHppWebhook(refund({ status: "DECLINED", reference_id: "REF1", amount: 100 }));
    expect(out).toEqual({ handled: true, referenceId: "REF1" });
    expect(payments()[0].status).not.toBe("REFUNDED");
    expect(balance()).toBe(100);
  });

  it("by the provider's own transaction id, with no reference", async () => {
    const out = await handleWaafiPayHppWebhook(refund({ status: "DECLINED", transaction_id: "WP-1" }));
    expect(out).toEqual({ handled: true, referenceId: "REF1" });
  });

  it("by its amount, with neither", async () => {
    const out = await handleWaafiPayHppWebhook(refund({ status: "DECLINED", amount: 100 }));
    expect(out).toEqual({ handled: true, referenceId: "REF1" });
  });

  it("a refund that matches no transaction of the Company is acknowledged with no target", async () => {
    const out = await handleWaafiPayHppWebhook(refund({ status: "APPROVED", reference_id: "NO-SUCH-REF" }));
    expect(out).toEqual({ handled: true, referenceId: "NO-SUCH-REF" });
    expect(payments()[0].status).not.toBe("REFUNDED");
  });

  it("an approved refund reverses the Payment: REFUNDED, the money out of the account, the Invoice owing again", async () => {
    const out = await handleWaafiPayHppWebhook(refund({ status: "APPROVED", reference_id: "REF1", transaction_id: "WP-1", amount: 100 }));
    expect(out).toEqual({ handled: true, referenceId: "REF1" });
    expect(payments()[0].status).toBe("REFUNDED");
    expect(txRow().status).toBe("REFUNDED");
    expect(balance()).toBe(0);
    expect(invoiceRow()).toMatchObject({ paidAmount: 0, balance: 300 });
  });
});
