import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Brief 17, ledger read A1 through the HANDLER (ledger review F10): POST /admin/expenses with
 * "Charge to owner" on a Unit that is not in Property Management on the Expense's date is answered
 * 409 with the code, in plain words, before anything is written. FakePrisma with the schema, the real
 * handler; only the global client is the fake. The service's own refusal, the control and the
 * postings are in src/services/owner-charge.b17.test.ts. Every name and number is invented.
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { createExpense } from "./ExpenseController";

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const ADMIN = hex(0xad);
const DAYAX = hex(0xb1);
const FLAT1 = hex(0x101);
const FLAT7 = hex(0x107);
const HODAN = hex(0x0a1);
const ZAHRA = hex(0x0a3);
const BANK = hex(0xe01);
const REPAIRS = hex(0xca1);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);

function world() {
  const fake = new FakePrisma({ schema: true });
  h.db = fake;
  fake.seed("company", { id: C, name: "Invented Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  fake.seed("account", { id: BANK, companyId: C, name: "Salaam Bank", balance: 1000, isDeleted: false, isActive: true });
  fake.seed("expenseCategory", { id: REPAIRS, companyId: C, name: "Repairs", isActive: true, isDeleted: false });
  fake.seed("building", { id: DAYAX, companyId: C, name: "Dayax", isDeleted: false });
  for (const [id, unitNumber, ownerId, name] of [[FLAT1, "1", HODAN, "Hodan Invented"], [FLAT7, "7", ZAHRA, "Zahra Invented"]] as const) {
    fake.seed("unit", { id, companyId: C, buildingId: DAYAX, unitNumber, floorNumber: 1, isDeleted: false });
    fake.seed("user", { id: ownerId, companyId: C, role: "PROPERTY_OWNER", name, email: `${unitNumber}@example.test`, password: "x", isActive: true, isDeleted: false });
    fake.seed("ownership", { companyId: C, unitId: id, ownerId, startDate: D("2026-08-10"), endDate: null, isActive: true, isDeleted: false });
  }
  // The tick: Dayax is in Property Management from 10 August 2026, with flat 7 only.
  fake.seed("pmBuildingAttachment", { companyId: C, buildingId: DAYAX, effectiveFrom: D("2026-08-10"), effectiveTo: null, openSlot: "OPEN" });
  fake.seed("rentalUnit", { companyId: C, unitId: FLAT7, effectiveFrom: D("2026-08-10"), effectiveTo: null });
}

function post(body: Record<string, unknown>) {
  let status = 200;
  let answer = {} as { success?: boolean; error?: string; code?: string };
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: typeof answer) {
      answer = b;
      return res;
    },
  };
  const req = { params: {}, query: {}, body, ip: "127.0.0.1", user: { id: ADMIN, email: "ahmed@example.test", companyId: C, role: "ADMIN", name: "Ahmed" }, socket: { remoteAddress: "127.0.0.1" }, headers: {}, get: () => undefined };
  return Promise.resolve(createExpense(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body: answer }));
}

const repair = (unitId: string, over: Record<string, unknown> = {}) => ({
  title: "Pump repair",
  amount: 120,
  categoryId: REPAIRS,
  accountId: BANK,
  unitId,
  isOwnerChargeable: true,
  expenseDate: "2026-11-03",
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-13T09:00:00Z"));
  world();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("brief 17 A1, the handler: POST /admin/expenses with Charge to owner", () => {
  it("answers 409 with the code and the plain words for flat 1, and writes nothing", async () => {
    const out = await post(repair(FLAT1));
    expect(out.status).toBe(409);
    expect(out.body).toEqual({
      success: false,
      error:
        "Unit 1 is not in Property Management on the date of this work, so its owner cannot be charged for it. An owner is charged because a service was agreed, not because they own the unit. Record the cost without charging the owner. Nothing was changed.",
      code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT",
    });
    expect(h.db.all("expense")).toEqual([]);
    expect(h.db.all("ownerLedgerTransaction")).toEqual([]);
    expect(h.db.all("account").find((a) => a.id === BANK)).toMatchObject({ balance: 1000 });
  });

  it("ledger review F4: the Expense's date decides in the handler too (work on flat 7 dated before its role began is refused)", async () => {
    const out = await post(repair(FLAT7, { expenseDate: "2026-08-01" }));
    expect(out.status).toBe(409);
    expect(out.body).toMatchObject({ success: false, code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT" });
    expect(h.db.all("expense")).toEqual([]);
  });

  it("the older answers are as they were: no unit chosen, and a unit with no owner (400, no code)", async () => {
    const none = await post(repair(FLAT1, { unitId: undefined }));
    expect(none.status).toBe(400);
    expect(none.body).toEqual({ success: false, error: "Select a unit to charge the owner" });
    Object.assign(h.db.all("ownership").find((o) => o.unitId === FLAT1)!, { isActive: false });
    const unowned = await post(repair(FLAT1));
    expect(unowned.status).toBe(400);
    expect(unowned.body).toEqual({ success: false, error: "This unit has no owner to charge" });
  });
});
