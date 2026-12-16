import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * F2 (phase 3; owner ruling 2, 16 Dec): THE POSTGRESQL TWIN OF cancel-bill.race.mongo.test.ts (ticket 96 - a PAID
 * bill is never cancellable).
 *
 * The cancel route (`UtilityBillController.deleteUtilityBill`) reads the bill and then writes CANCELLED with a
 * CONDITIONAL updateMany (status still DRAFT or SENT). A mark-paid landing between that read and that write must
 * leave the bill PAID and the cancel refused 409 BILL_ALREADY_PAID. The interleaving is deterministic, as in the
 * mongo twin: `@/lib/prisma` is the process's real client on PostgreSQL, wrapped so that a hook runs right after
 * the route's read of the bill and before its write; the hook runs mark-paid's exact write on the real database.
 *
 * The mongo twin's legacy cases (no `isVoided` field, `isVoided: null`, no status) cannot be stored here:
 * `is_voided` is NOT NULL DEFAULT false and `status` NOT NULL DEFAULT 'DRAFT' on PostgreSQL (migrations-postgres/0001).
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js
 * POSTGRES_SUITES). Makes and drops its own schema, `f2_cancel_bill_<pid>`.
 */
const env = vi.hoisted(() => ({ afterBillRead: null as null | (() => Promise<void>), ctx: null as unknown }));

vi.mock("@/lib/prisma", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/prisma")>();
  const real = mod.default;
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
  return { ...mod, default: wrapped };
});
vi.mock("./utility.helpers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./utility.helpers")>()),
  resolveUtilityContext: async () => env.ctx,
}));
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

import type { Response } from "express";
import { dropScratchSchema, hexId, insertRow, makeScratchSchema, PG_URL, record, type Raw } from "@/test-support/pg-race";

const SCHEMA = `f2_cancel_bill_${process.pid}`;
const NOW = new Date("2026-12-16T10:00:00.000Z");
const utilityCompanyId = hexId(0x0c1);
const parentCompanyId = hexId(0x0c2);
const utilityCustomerId = hexId(0x0c3);

let raw: Raw;
let prisma: import("@prisma/client").PrismaClient;
let deleteUtilityBill: typeof import("./UtilityBillController").deleteUtilityBill;

describe.skipIf(!PG_URL)("F2: a paid bill is never cancellable, on a real PostgreSQL (twin of ticket 96)", { timeout: 60_000 }, () => {
  let n = 0;
  // Mark-paid's write, verbatim (UtilityBillController.markUtilityBillPaid): conditional on DRAFT/SENT.
  const markPaid = (id: string) =>
    prisma.utilityBill.updateMany({
      where: { id, status: { in: ["DRAFT", "SENT"] } },
      data: { status: "PAID", paidAt: new Date(), paidAmount: 120, paidMethod: "MOBILE", paidReference: "THE-OTHER-RECEIPT" },
    });
  const makeBill = async (status: "DRAFT" | "SENT") => {
    const id = hexId(0xb111 + ++n);
    await insertRow(raw, SCHEMA, "utility_bill", {
      id, bill_number: `UB-F2-${n}`, utility_company_id: utilityCompanyId, utility_customer_id: utilityCustomerId, company_id: parentCompanyId,
      previous_reading: 0, current_reading: 60, units_used: 60, rate_per_unit: 2, unit_label: "kWh", usage_cost: 120, total_amount: 120, status, updated_at: NOW,
    });
    return { id };
  };
  const read = async (id: string) =>
    (await raw.$queryRawUnsafe<Array<{ status: string; is_voided: boolean; paid_reference: string | null }>>(`SELECT status::text AS status, is_voided, paid_reference FROM utility_bill WHERE id = $1`, id))[0];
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
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    await insertRow(raw, SCHEMA, "utility_company", { id: utilityCompanyId, name: "Race Water", type: "WATER", company_id: parentCompanyId, updated_at: NOW });
    await insertRow(raw, SCHEMA, "utility_customer", { id: utilityCustomerId, house_no: "A1", customer_name: "Race Tenant", utility_company_id: utilityCompanyId, company_id: parentCompanyId, updated_at: NOW });
    env.ctx = { userId: hexId(0x0c4), utilityCompanyId, parentCompanyId, assignedUtilityCompanyIds: [utilityCompanyId] };
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    vi.resetModules();
    deleteUtilityBill = (await import("./UtilityBillController")).deleteUtilityBill;
    prisma = (await import("@/lib/prisma")).default as unknown as typeof prisma;
  }, 180_000);

  afterAll(async () => {
    if (prisma) await prisma.$disconnect();
    await dropScratchSchema(raw, SCHEMA);
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    env.afterBillRead = null;
  });

  it("control: with no race, a SENT bill is cancelled and voided in one write", async () => {
    const bill = await makeBill("SENT");
    const out = await cancelRoute(bill.id);
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(await read(bill.id)).toMatchObject({ status: "CANCELLED", is_voided: true });
  });

  it("mark-paid landing between cancel's check and its write: the bill stays PAID, is_voided false, 409", async () => {
    const bill = await makeBill("SENT");
    env.afterBillRead = async () => {
      expect((await markPaid(bill.id)).count).toBe(1);
    };
    const out = await cancelRoute(bill.id);
    const row = await read(bill.id);
    record("cancel-bill-mark-paid-between", { reply: out, row });
    expect(row).toEqual({ status: "PAID", is_voided: false, paid_reference: "THE-OTHER-RECEIPT" });
    expect(out.status, JSON.stringify(out.body)).toBe(409);
    expect(out.body).toMatchObject({ success: false, code: "BILL_ALREADY_PAID" });
  });

  it("a bill that is already PAID is refused, not cancelled", async () => {
    const bill = await makeBill("SENT");
    await markPaid(bill.id);
    const before = await read(bill.id);
    const out = await cancelRoute(bill.id);
    expect(out.status, JSON.stringify(out.body)).toBe(409);
    expect(out.body).toMatchObject({ success: false, code: "BILL_ALREADY_PAID" });
    expect(await read(bill.id)).toEqual(before);
  });

  it("a bill that does not exist is still 404", async () => {
    const out = await cancelRoute(hexId(0xdead));
    expect(out.status).toBe(404);
  });
});
