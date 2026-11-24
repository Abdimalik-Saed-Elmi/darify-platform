import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * "RECORD PAYMENT" NOW RECORDS THE PAYMENT (the owner, 17 November 2026, 01:20, first in the lane at
 * 05:30):
 *
 *   "'Record payment' that records nothing goes into the money lane, high. Worse than the dead Delete
 *    button: that one refused honestly. This one tells a service provider that money was received and
 *    writes a status and a timestamp — no amount, no method, no account, no entry. **A system that says
 *    money arrived when nothing was recorded is lying to the person who trusts it most.**"
 *
 * It wrote exactly `{ status: PAID, paidAt: new Date() }`.
 *
 * THIS IS VERSION (a) OF TWO, taken on the recommendation: he put it first in the lane without
 * choosing between my four-hour and seventeen-hour versions. (a) records the amount on the bill;
 * (b) is a `UtilityBillPayment` model with a history and a way back, to be built when a provider asks
 * for a partial payment.
 *
 * So the two refusals below are the heart of this file, and they are what keeps (a) from being a
 * documented lie instead of a silent one: **the bill holds one amount and no history**, so an amount
 * over the total is refused, and an amount under it is refused rather than marked paid.
 */
const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  /*
   * A HOOK THAT RUNS BETWEEN THE READ AND THE WRITE, so the race can be simulated for real rather than
   * pinned as text. It has to live in the mock, not on the fake: `FakePrisma.asGlobalClient` is a
   * getter that builds a NEW Proxy on every access, so assigning to
   * `db.asGlobalClient.utilityBill.findFirst` writes to an object thrown away immediately - which is
   * exactly how my first attempt at this test passed the route and returned 200. The fake was innocent;
   * I had patched a temporary.
   */
  afterBillRead: null as null | (() => void),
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
            h.afterBillRead?.();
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
        if (a instanceof Error) { console.info(`[rp] ${a.name}: ${a.message}`); console.info(a.stack ?? ""); }
        else console.info(`[rp] ${String(a)}`);
      }
    },
    warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined,
  },
}));

import type { Response } from "express";
import { FakePrisma } from "@/test-support/fake-prisma";
import { markUtilityBillPaid, updateUtilityBill, billSelect } from "@/controller/utility/UtilityBillController";

const PARENT = "665f0000000000000000c001";
const PROVIDER = "665f0000000000000000u001";
const BILL = "665f0000000000000000b001";
const ADMIN = { id: "665f0000000000000000a001", role: "UTILITY_ADMIN", utilityCompanyId: PROVIDER, name: "Ayan", email: "a@x.test" };

function call(body: unknown, handler: typeof markUtilityBillPaid = markUtilityBillPaid) {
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

function seed(total = 120) {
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
    totalAmount: total,
    status: "SENT",
    isDeleted: false,
  });
}

const bill = () => (h.db.all("utilityBill") as Array<Record<string, unknown>>)[0];

beforeEach(() => {
  h.afterBillRead = null;
  seed();
});

describe("recording a utility payment records what was received", () => {
  it("a payment in full records the amount, how it arrived and the reference", async () => {
    const out = await call({ amount: 120, method: "MOBILE", reference: "EVC-88213" });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    const b = bill();
    expect(b.status).toBe("PAID");
    expect(b.paidAmount).toBe(120);
    expect(b.paidMethod).toBe("MOBILE");
    expect(b.paidReference).toBe("EVC-88213");
    expect(b.paidAt, "and when").toBeTruthy();
  });

  it("PLANTED: more than the bill is refused — recording a number the system knows is wrong", async () => {
    const out = await call({ amount: 500, method: "CASH" });
    expect(out.status).toBe(400);
    expect(out.body).toMatchObject({ code: "AMOUNT_OVER_TOTAL" });
    expect(bill().status, "and the bill is untouched").toBe("SENT");
    expect(bill().paidAmount).toBeFalsy();
  });

  it("PLANTED: part of the bill is refused, and the refusal names what is left", async () => {
    const out = await call({ amount: 50, method: "CASH" });
    expect(out.status).toBe(400);
    expect(out.body).toMatchObject({ code: "PARTIAL_PAYMENT_NOT_RECORDABLE" });
    expect(String(out.body.error), "it must name the remainder, so a provider is not left guessing").toMatch(/remaining 70/);
    expect(bill().status, "NOT marked paid for 50 of 120").toBe("SENT");
  });

  it("PLANTED: zero is refused — the old behaviour was an unnamed amount, and zero is the same lie", async () => {
    const out = await call({ amount: 0, method: "CASH" });
    expect(out.status).toBe(400);
    expect(out.body).toMatchObject({ code: "AMOUNT_REQUIRED" });
    expect(bill().status).toBe("SENT");
  });

  it("PLANTED: an empty body is refused, which is exactly what the old route accepted", async () => {
    const out = await call({});
    expect(out.status).toBe(400);
    expect(bill().status, "the old route would have marked this PAID with no amount at all").toBe("SENT");
  });

  it("PLANTED: a negative amount is refused by the schema (his every-money-input rule)", async () => {
    const out = await call({ amount: -120, method: "CASH" });
    expect(out.status).toBe(400);
    expect(JSON.stringify(out.body)).toMatch(/cannot be negative/);
    expect(bill().status).toBe("SENT");
  });

  it("an unknown method is refused: the three are how money actually arrives here", async () => {
    const out = await call({ amount: 120, method: "CRYPTO" });
    expect(out.status).toBe(400);
    expect(bill().status).toBe("SENT");
  });

  it("the reference is optional, because a cash payment often has none", async () => {
    const out = await call({ amount: 120, method: "CASH" });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(bill().paidReference).toBeNull();
    expect(bill().paidAmount).toBe(120);
  });

  it("and a bill that is already paid is still refused, as it was before", async () => {
    seed(120);
    await call({ amount: 120, method: "CASH" });
    const out = await call({ amount: 120, method: "CASH" });
    expect(out.status).toBe(400);
    expect(String(out.body.error)).toMatch(/unpaid/i);
  });
});

/*
 * THE THREE THE FIRST NINE COULD NOT SEE - every one found by an independent review of the money
 * change, as the owner's standing rule requires, and every one confirmed by me before it was fixed.
 */
describe("what the independent review found", () => {
  it("a PAID bill cannot be edited, so nothing can raise its total after the fact", async () => {
    await call({ amount: 120, method: "CASH" });
    expect(bill().status).toBe("PAID");

    // The reviewer's own runtime proof, kept: PUT previousBalance 500 left { PAID, total 620, paid 120 }.
    const out = await call({ previousBalance: 500 }, updateUtilityBill as typeof markUtilityBillPaid);
    expect(out.status, JSON.stringify(out.body)).toBe(409);
    expect(out.body).toMatchObject({ code: "PAID_BILL_NOT_EDITABLE" });
    expect(bill().totalAmount, "the charge is untouched").toBe(120);
    expect(bill().paidAmount).toBe(120);
  });

  it("PLANTED: the race is refused - the bill is claimed by its status, not by its id alone", async () => {
    /*
     * A REAL SIMULATION, not a text pin. The route reads the bill, then writes. Here the row is
     * flipped to PAID by someone else in between, which is precisely the window: the old code wrote
     * by id and would have overwritten the first receipt, and `updateMany` with the status in its
     * `where` matches nothing instead.
     */
    let raced = false;
    h.afterBillRead = () => {
      if (raced) return;
      raced = true;
      const other = h.db.all("utilityBill")[0] as Record<string, unknown>;
      other.status = "PAID";
      other.paidAmount = 120;
      other.paidReference = "THE-OTHER-RECEIPT";
    };

    const out = await call({ amount: 120, method: "MOBILE", reference: "MINE" });
    expect(out.status, JSON.stringify(out.body)).toBe(409);
    expect(out.body).toMatchObject({ code: "ALREADY_RECORDED" });
    expect(bill().paidReference, "the receipt already there is left alone").toBe("THE-OTHER-RECEIPT");
  });

  it("the payment is in the response's shape, not only in the database", () => {
    /*
     * AN HONEST TEXT PIN, AND IT SAYS SO. `billSelect` left the three new fields out, so the amount
     * went into the database and into no response - "the provider still reads 'paid, at 06:12' with
     * no amount", the same sentence the ruling was about, one layer out.
     *
     * This cannot be proved behaviourally in this harness: FakePrisma's `shape()` never projects
     * scalars (it starts from the whole row and only adds relations named in `select`), so a response
     * assertion passes whether or not the field is selected. The reviewer established that by having
     * the opposite test pass. So this pins the select object itself, which is what a regression would
     * drop, and the real projection is the kind of thing only a first-real-data gate can settle.
     */
    expect(billSelect).toMatchObject({ paidAmount: true, paidMethod: true, paidReference: true });
  });
});
