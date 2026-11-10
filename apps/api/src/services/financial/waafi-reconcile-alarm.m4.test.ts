import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * M4 (Tier 2), ledger review note 1 / acceptance condition 5: the WaafiPay reconcile path
 * swallows a failed finalize (the customer approved, but the payment and its books did not
 * save). That swallow must raise the alarm: the tagged log line AND a durable PostingFailure
 * row with operation WAAFI_RECONCILE_FINALIZE. It is the one alarm that means money was taken
 * and nothing was recorded.
 *
 * Fault injection: the books posting inside finalize's transaction throws.
 */

const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  fault: false,
  logs: [] as string[],
}));

vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => {
  const push = (...args: unknown[]) => h.logs.push(args.map((a) => (typeof a === "string" ? a : a instanceof Error ? a.message : JSON.stringify(a))).join(" "));
  return { default: { error: push, warn: push, info: () => undefined } };
});
vi.mock("@/services/rent-schedule.service", () => ({ syncRentScheduleFromInvoice: async () => undefined }));
vi.mock("@/services/financial/rent-postings.service", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/services/financial/rent-postings.service")>();
  return {
    ...real,
    recordPaymentInBooks: async (...args: Parameters<typeof real.recordPaymentInBooks>) => {
      if (h.fault) throw new Error("injected books posting fault");
      return real.recordPaymentInBooks(...args);
    },
  };
});

import { FakePrisma } from "@/test-support/fake-prisma";
import { reconcileInFlightWaafiTransactions } from "./waafi-invoice-payment.service";

const C = "000000000000000000000c01";
const INV = "000000000000000000000101";
const TEN = "000000000000000000000201";
const ACC = "000000000000000000000301";
const approved = { responseCode: "2001", responseMsg: "Payment approved", params: { referenceId: "REF1", state: "APPROVED", transactionId: "WP-1" } };

beforeEach(() => {
  h.fault = false;
  h.logs.length = 0;
  const db = new FakePrisma({ schema: true });
  h.db = db;
  db.seed("company", { id: C, name: "Co", currency: "USD", email: "c@x", phone: "1", country: "SO", city: "M", businessType: "PROPERTY_MANAGEMENT" });
  db.seed("account", { id: ACC, companyId: C, name: "EVC", code: "EVC", type: "MOBILE_MONEY", balance: 0, isDeleted: false, isActive: true });
  db.seed("invoice", {
    id: INV, companyId: C, invoiceNumber: "INV-25-000001", tenantId: TEN, unitId: "u1", buildingId: "b1", leaseId: "l1",
    totalAmount: 300, rentAmount: 300, securityDepositAmount: null, includesSecurityDeposit: false,
    waterAmount: null, electricityAmount: null, wasteAmount: null, paidAmount: 0, balance: 300, status: "PENDING",
    dueDate: new Date("2025-03-05T00:00:00Z"), invoiceDate: new Date("2025-03-01T00:00:00Z"),
    periodStartDate: new Date("2025-03-01T00:00:00Z"), periodEndDate: new Date("2025-03-31T00:00:00Z"), isDeleted: false,
  });
  // In flight, and the provider's stored answer already says approved: reconcile finalizes it.
  db.seed("waafiPayTransaction", {
    referenceId: "REF1", amount: 100, currency: "USD", phone: "616", status: "PROCESSING",
    companyId: C, invoiceId: INV, tenantId: TEN, rawResponse: approved, responseCode: "2001",
  });
});

const payments = () => h.db.all("financialPayment").filter((p) => p.gatewayReference === "REF1");
const txRow = () => h.db.all("waafiPayTransaction").find((t) => t.referenceId === "REF1")!;
const alarms = () => h.db.all("postingFailure");

describe("M4: WaafiPay reconcile, a swallowed finalize failure raises the alarm", () => {
  it("the books posting fails: reconcile still returns, nothing is recorded, and the WAAFI_RECONCILE_FINALIZE row is written", async () => {
    h.fault = true;
    await expect(reconcileInFlightWaafiTransactions(INV)).resolves.toBeUndefined();

    // The finalize transaction rolled back: no payment, no cash, still in flight.
    expect(payments()).toHaveLength(0);
    expect(h.db.all("account").find((a) => a.id === ACC)!.balance).toBe(0);
    expect(txRow().status).toBe("PROCESSING");

    expect(alarms()).toEqual([
      expect.objectContaining({
        companyId: C,
        operation: "WAAFI_RECONCILE_FINALIZE",
        sourceType: "WAAFI_PAY_TRANSACTION",
        sourceId: "REF1",
        errorName: "Error",
        errorMessage: "injected books posting fault",
      }),
    ]);
    expect(
      h.logs.some((l) => l.includes("[BOOKS_POSTING_FAILED]") && l.includes("operation=WAAFI_RECONCILE_FINALIZE") && l.includes("source=WAAFI_PAY_TRANSACTION:REF1")),
    ).toBe(true);
  });

  it("each reconcile that fails again writes another row (append-only; group by sourceId)", async () => {
    h.fault = true;
    await reconcileInFlightWaafiTransactions(INV);
    await reconcileInFlightWaafiTransactions(INV);
    expect(alarms().map((r) => [r.operation, r.sourceId])).toEqual([
      ["WAAFI_RECONCILE_FINALIZE", "REF1"],
      ["WAAFI_RECONCILE_FINALIZE", "REF1"],
    ]);
  });

  it("control: with no fault, reconcile records the payment once and raises no alarm", async () => {
    await reconcileInFlightWaafiTransactions(INV);
    expect(payments()).toHaveLength(1);
    expect(txRow().status).toBe("COMPLETED");
    expect(alarms()).toHaveLength(0);
    expect(h.logs.some((l) => l.includes("[BOOKS_POSTING_FAILED]"))).toBe(false);
  });
});
