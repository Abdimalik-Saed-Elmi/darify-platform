import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * TICKET 96 - a PAID bill is never cancellable (the owner, 6 December 2026), against a REAL local
 * mongod with synthetic data only.
 *
 * Ticket 90's writer table found it: the cancel route (`UtilityBillController.deleteUtilityBill`)
 * read the bill, refused only CANCELLED, and then wrote `{ status: CANCELLED, isVoided: true }` BY ID.
 * So a mark-paid landing between that read and that write was overwritten: a bill with a payment on
 * it became CANCELLED and voided. And a bill that was already PAID was cancelled outright.
 *
 * The interleaving is deterministic: `@/lib/prisma` is the real client, wrapped so that a hook runs
 * right after the route's read of the bill and before its write. The hook runs mark-paid's exact
 * write (its conditional `updateMany`) on the real database. The route is called as Express calls it;
 * only `resolveUtilityContext` is replaced, with the context a utility admin of this provider gets.
 *
 * Run it (a throwaway replica-set mongod; its `_test` database is dropped before and after):
 *   CANCEL_RACE_TEST_URL="mongodb://127.0.0.1:27596/b96_cancel_race_test?replicaSet=rs0&directConnection=true" \
 *     npx vitest run src/controller/utility/cancel-bill.race.mongo.test.ts
 *
 * Skipped unless the URL is set, is 127.0.0.1, and names a database ending `_test`.
 */
const env = vi.hoisted(() => {
  const url = process.env.CANCEL_RACE_TEST_URL;
  const local = !!url && /^mongodb:\/\/127\.0\.0\.1:\d+\/[A-Za-z0-9_]+_test\?/.test(url);
  if (local) process.env.DATABASE_URL = url;
  return { url, local, afterBillRead: null as null | (() => Promise<void>), ctx: null as unknown };
});

vi.mock("@/lib/prisma", async () => {
  const real = (await vi.importActual<typeof import("@/lib/prisma")>("@/lib/prisma")).default;
  const wrapped = new Proxy(real, {
    get: (target, p, receiver) => {
      const value = Reflect.get(target, p, receiver);
      if (p !== "utilityBill") return value;
      return new Proxy(value as object, {
        get: (m, call) => {
          const fn = (m as Record<string | symbol, unknown>)[call];
          if (call !== "findFirst" || typeof fn !== "function") return fn;
          return async (...args: unknown[]) => {
            const row = await (fn as (...a: unknown[]) => Promise<unknown>).apply(m, args);
            const hook = env.afterBillRead;
            env.afterBillRead = null; // once: the race is the route's first read and its write
            if (hook) await hook();
            return row;
          };
        },
      });
    },
  });
  return { default: wrapped };
});
vi.mock("./utility.helpers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./utility.helpers")>()),
  resolveUtilityContext: async () => env.ctx,
}));
vi.mock("@/utils/logger", () => ({
  default: {
    error: (...args: unknown[]) => console.info("[t96]", ...args),
    warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined,
  },
}));

import type { Response } from "express";
import { MongoClient, ObjectId } from "mongodb";
import prisma from "@/lib/prisma";
import { deleteUtilityBill } from "./UtilityBillController";

const DB = env.local ? new URL(env.url!).pathname.slice(1) : "";

describe.skipIf(!env.local)("ticket 96: a paid bill is never cancellable, on a real mongod", { timeout: 60_000 }, () => {
  let mongo: MongoClient;
  const utilityCompanyId = new ObjectId().toHexString();
  const parentCompanyId = new ObjectId().toHexString();
  let utilityCustomerId: string;

  // Mark-paid's write, verbatim (UtilityBillController.markUtilityBillPaid): conditional on DRAFT/SENT.
  const markPaid = (id: string) =>
    prisma.utilityBill.updateMany({
      where: { id, status: { in: ["DRAFT", "SENT"] } },
      data: { status: "PAID", paidAt: new Date(), paidAmount: 120, paidMethod: "MOBILE", paidReference: "THE-OTHER-RECEIPT" },
    });

  const makeBill = async (status: "DRAFT" | "SENT") =>
    prisma.utilityBill.create({
      data: {
        billNumber: `UB-${Math.random().toString(36).slice(2, 8)}`,
        utilityCompanyId,
        utilityCustomerId,
        parentCompanyId,
        previousReading: 0,
        currentReading: 60,
        unitsUsed: 60,
        ratePerUnit: 2,
        unitLabel: "kWh",
        usageCost: 120,
        totalAmount: 120,
        status,
      },
    });

  const read = (id: string) => mongo.db(DB).collection("UtilityBill").findOne({ _id: new ObjectId(id) });

  const cancelRoute = async (billId: string) => {
    let status = 200;
    let body: Record<string, unknown> = {};
    const res = {
      status(c: number) { status = c; return res; },
      json(b: Record<string, unknown>) { body = b; return res; },
    };
    await deleteUtilityBill({ params: { billId }, query: {}, body: {}, user: { id: "x" } } as never, res as unknown as Response);
    return { status, body };
  };

  beforeAll(async () => {
    mongo = await MongoClient.connect(env.url!);
    await mongo.db(DB).dropDatabase();
    await prisma.utilityCompany.create({
      data: { id: utilityCompanyId, name: "Race Water", type: "WATER", parentCompanyId },
    });
    const customer = await prisma.utilityCustomer.create({
      data: { houseNo: "A1", customerName: "Race Tenant", utilityCompanyId, parentCompanyId },
    });
    utilityCustomerId = customer.id;
    env.ctx = { userId: new ObjectId().toHexString(), utilityCompanyId, parentCompanyId, assignedUtilityCompanyIds: [utilityCompanyId] };
  });

  afterAll(async () => {
    await mongo?.db(DB).dropDatabase();
    await mongo?.close();
    await prisma.$disconnect();
  });

  beforeEach(() => {
    env.afterBillRead = null;
  });

  it("control: with no race, a SENT bill is cancelled and voided in one write", async () => {
    const bill = await makeBill("SENT");
    const out = await cancelRoute(bill.id);
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    const row = await read(bill.id);
    expect({ status: row?.status, isVoided: row?.isVoided }).toEqual({ status: "CANCELLED", isVoided: true });
  });

  it("mark-paid landing between cancel's check and its write: the bill stays PAID, isVoided not true, 409", async () => {
    const bill = await makeBill("SENT");
    env.afterBillRead = async () => {
      expect((await markPaid(bill.id)).count).toBe(1);
    };
    const out = await cancelRoute(bill.id);
    const row = await read(bill.id);
    expect({ status: row?.status, paidReference: row?.paidReference }).toEqual({ status: "PAID", paidReference: "THE-OTHER-RECEIPT" });
    expect(row?.isVoided).not.toBe(true);
    expect(out.status, JSON.stringify(out.body)).toBe(409);
    expect(out.body).toMatchObject({ success: false, code: "BILL_ALREADY_PAID" });
  });

  it("a bill that is already PAID is refused, not cancelled (the owner's ruling; it used to be allowed)", async () => {
    const bill = await makeBill("SENT");
    await markPaid(bill.id);
    const before = await read(bill.id);
    const out = await cancelRoute(bill.id);
    expect(out.status, JSON.stringify(out.body)).toBe(409);
    expect(out.body).toMatchObject({ success: false, code: "BILL_ALREADY_PAID" });
    expect(await read(bill.id)).toEqual(before);
  });

  it("a legacy bill with NO isVoided field is still cancellable (the where names the status only)", async () => {
    const bill = await makeBill("DRAFT");
    await mongo.db(DB).collection("UtilityBill").updateOne({ _id: new ObjectId(bill.id) }, { $unset: { isVoided: "" } });
    expect(await read(bill.id)).not.toHaveProperty("isVoided");
    const out = await cancelRoute(bill.id);
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    const row = await read(bill.id);
    expect({ status: row?.status, isVoided: row?.isVoided }).toEqual({ status: "CANCELLED", isVoided: true });
  });

  it("a legacy bill with isVoided: null is still cancellable", async () => {
    const bill = await makeBill("SENT");
    await mongo.db(DB).collection("UtilityBill").updateOne({ _id: new ObjectId(bill.id) }, { $set: { isVoided: null } });
    const out = await cancelRoute(bill.id);
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect((await read(bill.id))?.isVoided).toBe(true);
  });
  /*
   * FROM THE MONEY REVIEW: a bill that EXISTS with no status, or a null one, is matched by nothing in
   * the conditional write. Cancel succeeds only from DRAFT or SENT (the owner's ruling), so it is
   * refused - but with its own 409, never a 404 for a bill that is there.
   */
  for (const [label, shape] of [
    ["NO status field", { $unset: { status: "" } }],
    ["status: null", { $set: { status: null } }],
  ] as const) {
    it(`a bill with ${label} is refused 409 BILL_NOT_CANCELLABLE, not 404, and left unchanged`, async () => {
      const bill = await makeBill("SENT");
      await mongo.db(DB).collection("UtilityBill").updateOne({ _id: new ObjectId(bill.id) }, shape);
      const before = await read(bill.id);
      const out = await cancelRoute(bill.id);
      expect(out.status, JSON.stringify(out.body)).toBe(409);
      expect(out.body).toMatchObject({ success: false, code: "BILL_NOT_CANCELLABLE" });
      expect(typeof out.body.error).toBe("string");
      expect(await read(bill.id)).toEqual(before);
    });
  }

  it("a bill that does not exist is still 404", async () => {
    const out = await cancelRoute(new ObjectId().toHexString());
    expect(out.status).toBe(404);
  });
});
