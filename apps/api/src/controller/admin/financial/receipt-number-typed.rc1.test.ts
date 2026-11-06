import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Release condition 1 (ledger review of M2, 2026-11-06): a typed receipt number
 * is refused when ANY receipt of the Company already holds it, whether it was
 * created before or after the cutoff T, deleted or not. The lookup runs inside
 * the Payment's own transaction, and the refusal is the same 409 (single) or
 * row failure (bulk) that the partial unique index's P2002 already gives.
 *
 * The global prisma client is an in-memory FakePrisma. `h.index` simulates the
 * partial unique index FinancialPayment_companyId_receiptNumber_key
 * ({companyId, receiptNumber}, createdAt >= T) on creates inside a transaction:
 * it sees only receipts created at or after T, as the real index does.
 */

const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  /** T of the simulated partial index; null = no index (before the release). */
  indexFrom: null as Date | null,
  /** Make the simulated index refuse the next create (a concurrent typed collision). */
  forceCollision: false,
}));

vi.mock("@/lib/prisma", () => {
  const p2002 = () =>
    Object.assign(new Error("Unique constraint failed on the constraint: `FinancialPayment_companyId_receiptNumber_key`"), {
      code: "P2002",
      meta: { target: "FinancialPayment_companyId_receiptNumber_key" },
    });
  const withIndex = (tx: Record<string, unknown>) =>
    new Proxy(tx, {
      get(target, prop) {
        if (prop !== "financialPayment") return target[prop as string];
        const delegate = target.financialPayment as Record<string, (...a: unknown[]) => Promise<unknown>>;
        return new Proxy(delegate, {
          get(d, op) {
            if (op !== "create") return d[op as string];
            return async (args: { data: { companyId: string; receiptNumber: string } }) => {
              if (h.forceCollision) {
                h.forceCollision = false;
                throw p2002();
              }
              if (h.indexFrom) {
                const clash = await d.findFirst({
                  where: { companyId: args.data.companyId, receiptNumber: args.data.receiptNumber, createdAt: { gte: h.indexFrom } },
                });
                if (clash) throw p2002();
              }
              return d.create(args);
            };
          },
        });
      },
    });
  return {
    default: new Proxy(
      {},
      {
        get: (_t, prop) => {
          const real = h.db.asGlobalClient as unknown as Record<string | symbol, unknown>;
          if (prop !== "$transaction") return real[prop];
          const $transaction = real.$transaction as (fn: unknown, opts?: unknown) => Promise<unknown>;
          return (fn: unknown, opts?: unknown) =>
            typeof fn === "function"
              ? $transaction((tx: Record<string, unknown>) => (fn as (t: unknown) => unknown)(withIndex(tx)), opts)
              : $transaction(fn, opts);
        },
      },
    ),
  };
});
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));
vi.mock("@/services/rent-schedule.service", () => ({ syncRentScheduleFromInvoice: async () => undefined }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { createBulkPayments, createPayment } from "./PaymentController";

const C = "000000000000000000000c01";
const INV1 = "000000000000000000000101";
const INV2 = "000000000000000000000102";
const TEN = "000000000000000000000201";
const ACC = "000000000000000000000301";
const PM = "000000000000000000000401";
const T = new Date("2025-03-18T09:00:03.600Z");
const TAKEN = "This receipt number is already used. Leave it empty to get the next number.";

function call(handler: (req: Request, res: Response) => unknown, body: object) {
  let status = 200;
  let out: unknown;
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: unknown) {
      out = b;
      return res;
    },
  };
  const req = {
    params: {},
    query: {},
    body,
    user: { id: "a1", companyId: C, role: "ADMIN" },
    socket: { remoteAddress: "127.0.0.1" },
    headers: {},
    get: () => undefined,
  };
  return Promise.resolve(handler(req as unknown as Request, res as unknown as Response)).then(() => ({
    status,
    body: out as { success: boolean; error?: unknown; data?: Record<string, unknown> },
  }));
}

function invoice(id: string, unitId: string) {
  return {
    id, companyId: C, invoiceNumber: `INV-25-${id.slice(-4)}`, tenantId: TEN, unitId, buildingId: "b1", leaseId: "l1",
    totalAmount: 300, rentAmount: 300, securityDepositAmount: null, includesSecurityDeposit: false,
    waterAmount: null, electricityAmount: null, wasteAmount: null, paidAmount: 0, balance: 300, status: "PENDING",
    dueDate: new Date("2025-03-05T00:00:00Z"), invoiceDate: new Date("2025-03-01T00:00:00Z"),
    periodStartDate: new Date("2025-03-01T00:00:00Z"), periodEndDate: new Date("2025-03-31T00:00:00Z"), isDeleted: false,
  };
}

/** A receipt a customer already holds. */
function historical(receiptNumber: string, createdAt: Date, extra: object = {}) {
  return h.db.seed("financialPayment", {
    companyId: C, invoiceId: "000000000000000000000199", tenantId: TEN, unitId: "u9", amount: 50, accountId: ACC, paymentMethodId: PM,
    paidAt: createdAt, createdAt, receiptNumber, status: "PAID", isDeleted: false, allocatedRent: 0, ...extra,
  });
}

const row = (invoiceId: string, receiptNumber?: string) => ({
  invoiceId, tenantId: TEN, accountId: ACC, paymentMethodId: PM, amount: 100,
  paymentMonth: "2025-03", paidAt: "2025-03-18T09:00:05Z", ...(receiptNumber ? { receiptNumber } : {}),
});

const newPayments = () => h.db.all("financialPayment").filter((p) => p.amount === 100);
const accountBalance = () => h.db.all("account").find((a) => a.id === ACC)!.balance;

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.indexFrom = T; // after the release: the partial index exists
  h.forceCollision = false;
  h.db.seed("company", { id: C, name: "Co", currency: "USD", email: "c@x", phone: "1", country: "SO", city: "M", businessType: "PROPERTY_MANAGEMENT" });
  h.db.seed("tenant", { id: TEN, companyId: C, firstName: "A", lastName: "B", isDeleted: false });
  h.db.seed("account", { id: ACC, companyId: C, name: "Cash", code: "CASH", type: "CASH", balance: 0, isDeleted: false, isActive: true });
  h.db.seed("paymentMethod", { id: PM, companyId: C, name: "Cash", isDeleted: false, isActive: true });
  h.db.seed("invoice", invoice(INV1, "u1"));
  h.db.seed("invoice", invoice(INV2, "u2"));
});

describe("RC1: POST /payments, a typed receipt number already held", () => {
  it("held by a receipt from BEFORE T (the index can't see it): 409, nothing saved", async () => {
    historical("RCP-2025-00090", new Date("2025-02-10T08:00:00Z"));
    const out = await call(createPayment as never, row(INV1, "RCP-2025-00090"));
    expect(out.status).toBe(409);
    expect(out.body).toEqual({ success: false, error: TAKEN });
    expect(newPayments()).toHaveLength(0);
    expect(accountBalance()).toBe(0);
    expect(h.db.all("documentNumberCounter")).toHaveLength(0);
  });

  it("held by a deleted receipt from before T: 409 too (a customer may still hold it)", async () => {
    historical("MANUAL-0007", new Date("2025-02-10T08:00:00Z"), { isDeleted: true });
    const out = await call(createPayment as never, row(INV1, "MANUAL-0007"));
    expect(out.status).toBe(409);
    expect(newPayments()).toHaveLength(0);
  });

  it("held by a receipt from after T: 409", async () => {
    historical("MANUAL-0008", new Date("2025-03-18T09:00:04Z"));
    const out = await call(createPayment as never, row(INV1, "MANUAL-0008"));
    expect(out.status).toBe(409);
    expect(out.body).toEqual({ success: false, error: TAKEN });
    expect(newPayments()).toHaveLength(0);
  });

  it("the index's own P2002 (a concurrent typed collision) still answers the same 409, not a 500", async () => {
    h.forceCollision = true;
    const out = await call(createPayment as never, row(INV1, "MANUAL-0009"));
    expect(out.status).toBe(409);
    expect(out.body).toEqual({ success: false, error: TAKEN });
    expect(newPayments()).toHaveLength(0);
    expect(accountBalance()).toBe(0);
  });

  it("control: a typed number nobody holds is recorded as typed (201)", async () => {
    historical("RCP-2025-00090", new Date("2025-02-10T08:00:00Z"));
    const out = await call(createPayment as never, row(INV1, "MANUAL-0010"));
    expect(out.status).toBe(201);
    expect(newPayments().map((p) => p.receiptNumber)).toEqual(["MANUAL-0010"]);
    expect(accountBalance()).toBe(100);
  });

  it("control: no typed number takes the next counter number, above the floor", async () => {
    historical("RCP-2025-00090", new Date("2025-02-10T08:00:00Z"));
    const out = await call(createPayment as never, row(INV1));
    expect(out.status).toBe(201);
    expect(newPayments()[0].receiptNumber).toMatch(/^RCP-\d{4}-\d{5}$/);
  });
});

describe("RC1: POST /payments/bulk, a typed receipt number already held", () => {
  it("a row typing a number held before T fails with the same message; the other row is recorded (207)", async () => {
    historical("RCP-2025-00090", new Date("2025-02-10T08:00:00Z"));
    const out = await call(createBulkPayments as never, { payments: [row(INV1, "RCP-2025-00090"), row(INV2)] });
    expect(out.status).toBe(207);
    const data = out.body.data as { createdCount: number; failures: Array<{ index: number; error: string }> };
    expect(data.createdCount).toBe(1);
    expect(data.failures).toEqual([{ index: 0, invoiceId: INV1, error: TAKEN }]);
    expect(newPayments().map((p) => p.invoiceId)).toEqual([INV2]);
    expect(accountBalance()).toBe(100);
  });

  it("before the index exists, two rows typing the same new number: the second is refused", async () => {
    h.indexFrom = null;
    const out = await call(createBulkPayments as never, { payments: [row(INV1, "MANUAL-0011"), row(INV2, "MANUAL-0011")] });
    expect(out.status).toBe(207);
    const data = out.body.data as { createdCount: number; failures: Array<{ index: number; error: string }> };
    expect(data.createdCount).toBe(1);
    expect(data.failures).toEqual([{ index: 1, invoiceId: INV2, error: TAKEN }]);
    expect(newPayments().map((p) => p.receiptNumber)).toEqual(["MANUAL-0011"]);
  });

  it("the index's own P2002 on a row is the same row failure", async () => {
    h.forceCollision = true;
    const out = await call(createBulkPayments as never, { payments: [row(INV1, "MANUAL-0012")] });
    const data = out.body.data as { createdCount: number; failures: Array<{ index: number; error: string }> };
    expect(data.createdCount).toBe(0);
    expect(data.failures).toEqual([{ index: 0, invoiceId: INV1, error: TAKEN }]);
  });
});
