import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * TICKET 96 - A PAID BILL IS NEVER CANCELLABLE (the owner, 6 December 2026), and the 409s ticket 90
 * added to the send route, at the route.
 *
 * Same harness as record-payment.test.ts: FakePrisma behind `@/lib/prisma`, with a hook that runs
 * BETWEEN the route's read of the bill and its write, so a race is simulated for real rather than
 * pinned as text. The real-mongod version of the cancel race is cancel-bill.race.mongo.test.ts.
 *
 * Ticket 90's reviewer noted that `BILL_CANCELLED_DURING_SEND` had no route-level test; the two send
 * paths that can answer it (channels and portal) are covered here, with ticket 96's new
 * `BILL_PAID_DURING_SEND` beside each.
 */
const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  afterBillRead: null as null | (() => void),
  /** Stands in for the channel delivery: what happens to the bill while its messages are out. */
  duringChannelSend: null as null | (() => void),
}));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, {
    get: (_t, p) => {
      const model = (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p];
      if (p !== "utilityBill" || !model) return model;
      return new Proxy(model as object, {
        get: (m, call) => {
          const fn = (m as Record<string | symbol, unknown>)[call];
          if (call !== "findFirst" || typeof fn !== "function") return fn;
          return async (...args: unknown[]) => {
            const row = await (fn as (...a: unknown[]) => Promise<unknown>).apply(m, args);
            const hook = h.afterBillRead;
            h.afterBillRead = null; // once: the race is the first read and the write after it
            hook?.();
            return row;
          };
        },
      });
    },
  }),
}));
vi.mock("@/utils/logger", () => ({
  default: {
    error: (...args: unknown[]) => {
      for (const a of args) {
        if (a instanceof Error) { console.info(`[t96] ${a.name}: ${a.message}`); console.info(a.stack ?? ""); }
        else console.info(`[t96] ${String(a)}`);
      }
    },
    warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined,
  },
}));
/*
 * The channel path's messages are not this file's subject (the real delivery, with every sender
 * stubbed, is in utility-bill-reminder.race.mongo.test.ts). Here the delivery is replaced by: one
 * email "went out", the bill changed meanwhile, and the REAL conditional write decides.
 */
vi.mock("@/services/utility/utility-bill-reminder.service", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/services/utility/utility-bill-reminder.service")>();
  return {
    ...real,
    sendUtilityBillToTenant: vi.fn(async (input: { billId: string }) => {
      h.duringChannelSend?.();
      const statusWritten = await real.markUtilityBillSentIfStillSendable(input.billId);
      return { results: [{ channel: "email", success: true }], statusWritten };
    }),
  };
});

import type { Response } from "express";
import { FakePrisma } from "@/test-support/fake-prisma";
import { deleteUtilityBill, markUtilityBillPaid, sendUtilityBill } from "@/controller/utility/UtilityBillController";

const PARENT = "665f0000000000000000c001";
const PROVIDER = "665f0000000000000000u001";
const BILL = "665f0000000000000000b001";
const ADMIN = { id: "665f0000000000000000a001", role: "UTILITY_ADMIN", utilityCompanyId: PROVIDER, name: "Ayan", email: "a@x.test" };

type Handler = typeof deleteUtilityBill;
function call(handler: Handler, body: unknown = {}) {
  let status = 200;
  let payload: unknown;
  const res = {
    status(c: number) { status = c; return res; },
    json(b: unknown) { payload = b; return res; },
  };
  const req = { params: { billId: BILL }, query: {}, body, user: ADMIN, ip: "127.0.0.1", headers: {}, get: () => undefined };
  return Promise.resolve(handler(req as never, res as unknown as Response)).then(() => ({
    status,
    body: payload as Record<string, unknown>,
  }));
}

function seed(status: "DRAFT" | "SENT" | "PAID" | "CANCELLED") {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: PARENT, name: "Hamar Homes", currency: "USD", isActive: true, isDeleted: false });
  h.db.seed("utilityCompany", { id: PROVIDER, parentCompanyId: PARENT, name: "Beerta Power", isDeleted: false, isActive: true });
  h.db.seed("user", { ...ADMIN, companyId: PARENT, isDeleted: false, isActive: true });
  h.db.seed("utilityBill", {
    id: BILL,
    utilityCompanyId: PROVIDER,
    parentCompanyId: PARENT,
    billNumber: "UB-0001",
    unitsUsed: 60,
    ratePerUnit: 2,
    usageCost: 120,
    previousBalance: 0,
    totalAmount: 120,
    status,
    isVoided: status === "CANCELLED",
    ...(status === "PAID" ? { paidAmount: 120, paidMethod: "CASH", paidAt: new Date() } : {}),
    isDeleted: false,
  });
}

const bill = () => (h.db.all("utilityBill") as Array<Record<string, unknown>>)[0];
/** Mark-paid's write, as another user's request would make it land. */
const paidBySomeoneElse = () => Object.assign(bill(), { status: "PAID", paidAmount: 120, paidMethod: "MOBILE", paidReference: "THE-OTHER-RECEIPT" });
/** The cancel route's write, as another user's request would make it land. */
const cancelledBySomeoneElse = () => Object.assign(bill(), { status: "CANCELLED", isVoided: true });

beforeEach(() => {
  h.afterBillRead = null;
  h.duringChannelSend = null;
});

describe("ticket 96: cancel succeeds only from DRAFT or SENT", () => {
  it("control: a SENT bill is cancelled, and isVoided travels with the status", async () => {
    seed("SENT");
    const out = await call(deleteUtilityBill);
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect({ status: bill().status, isVoided: bill().isVoided }).toEqual({ status: "CANCELLED", isVoided: true });
  });

  it("control: a DRAFT bill is cancelled", async () => {
    seed("DRAFT");
    const out = await call(deleteUtilityBill);
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(bill().status).toBe("CANCELLED");
  });

  it("PLANTED: cancelling a PAID bill is refused, 409 BILL_ALREADY_PAID, and the payment is left alone", async () => {
    seed("PAID");
    const out = await call(deleteUtilityBill);
    expect(out.status, JSON.stringify(out.body)).toBe(409);
    expect(out.body).toMatchObject({ success: false, code: "BILL_ALREADY_PAID" });
    expect(String(out.body.error)).toMatch(/refund/);
    expect(bill().status).toBe("PAID");
    expect(bill().isVoided).not.toBe(true);
    expect(bill().paidAmount).toBe(120);
  });

  it("an already-cancelled bill keeps its existing answer: 400, 'Bill is already cancelled'", async () => {
    seed("CANCELLED");
    const out = await call(deleteUtilityBill);
    expect(out.status).toBe(400);
    expect(out.body).toEqual({ success: false, error: "Bill is already cancelled" });
  });

  it("PLANTED: mark-paid landing between cancel's check and its write - the bill stays PAID, 409", async () => {
    seed("SENT");
    h.afterBillRead = paidBySomeoneElse;
    const out = await call(deleteUtilityBill);
    expect(out.status, JSON.stringify(out.body)).toBe(409);
    expect(out.body).toMatchObject({ success: false, code: "BILL_ALREADY_PAID" });
    expect({ status: bill().status, isVoided: bill().isVoided }).toEqual({ status: "PAID", isVoided: false });
    expect(bill().paidReference, "the receipt is untouched").toBe("THE-OTHER-RECEIPT");
  });

  it("a second cancel landing between the check and the write gets the already-cancelled answer", async () => {
    seed("SENT");
    h.afterBillRead = cancelledBySomeoneElse;
    const out = await call(deleteUtilityBill);
    expect(out.status).toBe(400);
    expect(out.body).toEqual({ success: false, error: "Bill is already cancelled" });
    expect({ status: bill().status, isVoided: bill().isVoided }).toEqual({ status: "CANCELLED", isVoided: true });
  });

  it("and the other order: once cancelled, mark-paid still refuses (unchanged)", async () => {
    seed("SENT");
    await call(deleteUtilityBill);
    const out = await call(markUtilityBillPaid, { amount: 120, method: "CASH" });
    expect(out.status).toBe(400);
    expect(bill().status).toBe("CANCELLED");
  });
});

describe("the send route's 409s (ticket 90), and the PAID case named for what it is (ticket 96)", () => {
  it("portal send: cancelled after the check - 409 BILL_CANCELLED_DURING_SEND, bill stays CANCELLED", async () => {
    seed("DRAFT");
    h.afterBillRead = cancelledBySomeoneElse;
    const out = await call(sendUtilityBill);
    expect(out.status, JSON.stringify(out.body)).toBe(409);
    expect(out.body).toMatchObject({ success: false, code: "BILL_CANCELLED_DURING_SEND" });
    expect(String(out.body.error)).toMatch(/cancelled/);
    expect({ status: bill().status, isVoided: bill().isVoided }).toEqual({ status: "CANCELLED", isVoided: true });
  });

  it("portal send: paid after the check - 409 BILL_PAID_DURING_SEND, and the word is 'paid', not 'cancelled'", async () => {
    seed("DRAFT");
    h.afterBillRead = paidBySomeoneElse;
    const out = await call(sendUtilityBill);
    expect(out.status, JSON.stringify(out.body)).toBe(409);
    expect(out.body).toMatchObject({ success: false, code: "BILL_PAID_DURING_SEND" });
    expect(String(out.body.error)).toMatch(/paid/);
    expect(String(out.body.error)).not.toMatch(/cancel/i);
    expect(bill().status).toBe("PAID");
  });

  it("channel send: cancelled while the message was out - 409 BILL_CANCELLED_DURING_SEND with the results", async () => {
    seed("SENT");
    h.duringChannelSend = cancelledBySomeoneElse;
    const out = await call(sendUtilityBill, { channels: ["email"], toEmail: "t@example.test" });
    expect(out.status, JSON.stringify(out.body)).toBe(409);
    expect(out.body).toMatchObject({
      success: false,
      code: "BILL_CANCELLED_DURING_SEND",
      data: { results: [{ channel: "email", success: true }] },
    });
    expect(bill().status).toBe("CANCELLED");
  });

  it("channel send: paid while the message was out - 409 BILL_PAID_DURING_SEND, bill stays PAID", async () => {
    seed("SENT");
    h.duringChannelSend = paidBySomeoneElse;
    const out = await call(sendUtilityBill, { channels: ["email"], toEmail: "t@example.test" });
    expect(out.status, JSON.stringify(out.body)).toBe(409);
    expect(out.body).toMatchObject({ success: false, code: "BILL_PAID_DURING_SEND" });
    expect(String(out.body.error)).not.toMatch(/cancel/i);
    expect(bill().status).toBe("PAID");
  });

  it("control: a channel send with no race is 200 and the bill is SENT", async () => {
    seed("DRAFT");
    const out = await call(sendUtilityBill, { channels: ["email"], toEmail: "t@example.test" });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(bill().status).toBe("SENT");
  });
});
