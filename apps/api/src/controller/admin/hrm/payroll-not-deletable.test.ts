import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A PAID PAYROLL RUN CANNOT BE DELETED (the owner's un-record ruling 5, 16 November 2026):
 *
 *   "Journal entries left behind by a deleted run is the un-record family at its worst: money in the
 *    books pointing at something that no longer exists. If it must be undone, it is reversed and
 *    visible, never removed."
 *
 * `deletePayroll` soft-deleted ANY run — DRAFT, PROCESSED or PAID — and set it CANCELLED. Payroll money
 * moves per LINE (`paySalaryLine` posts a PAYROLL_LINE journal entry for each), so a run with paid
 * lines has money in the books and deleting it took that money's subject out of every list.
 *
 * AND THE GUARD ALREADY EXISTED ONE LEVEL DOWN, which is the part worth remembering:
 * `deletePayrollLine`, forty lines above in the same file, refuses with "Only draft payroll lines can
 * be deleted". A processed or paid line could not be removed on its own — and deleting the whole run
 * removed it anyway. **The run was the way round the line's own rule**, which is how most of these are
 * shaped: not a missing guard, a guard with a door beside it.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));
vi.mock("@/lib/audit-log-writer", () => ({ createAuditLog: async () => undefined }));

import type { Request, Response } from "express";
import { FakePrisma } from "@/test-support/fake-prisma";
import { deletePayroll } from "@/controller/admin/hrm/PayrollController";

const C = "665f0000000000000000c001";
const RUN = "665f0000000000000000p001";
const STAFF = { id: "665f0000000000000000a001", role: "ADMIN", companyId: C, name: "Ayan", email: "a@x.test" };

function call() {
  let status = 200;
  let payload: unknown;
  const res = {
    status(c: number) { status = c; return res; },
    json(b: unknown) { payload = b; return res; },
  };
  const req = { params: { payrollId: RUN }, query: {}, body: {}, user: STAFF, ip: "127.0.0.1", get: () => undefined };
  return Promise.resolve(deletePayroll(req as unknown as Request, res as unknown as Response)).then(() => ({
    status,
    body: payload as Record<string, unknown>,
  }));
}

function seedRun(lineStatuses: string[]) {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Hamar Homes", currency: "USD", isActive: true, isDeleted: false });
  h.db.seed("user", { ...STAFF, isDeleted: false, isActive: true });
  h.db.seed("payroll", { id: RUN, companyId: C, status: "PROCESSED", isDeleted: false });
  lineStatuses.forEach((st, i) =>
    h.db.seed("payrollLine", {
      payrollId: RUN,
      companyId: C,
      status: st,
      paidAt: st === "PAID" ? new Date("2026-11-01T00:00:00Z") : null,
      netPay: 400,
    }),
  );
}

const deleted = () => (h.db.all("payroll") as { isDeleted: boolean }[]).filter((p) => p.isDeleted).length;

beforeEach(() => seedRun([]));

describe("a payroll run with money in the books is not deletable", () => {
  it("PLANTED: a run with a PAID line is refused, and the run is left alone", async () => {
    seedRun(["PAID"]);
    const out = await call();
    expect(out.status).toBe(409);
    expect(out.body).toMatchObject({ code: "PAYROLL_NOT_DELETABLE" });
    expect(String(out.body.error), "it must say money has left the company").toMatch(/money has left the company/);
    expect(deleted(), "nothing may be soft-deleted").toBe(0);
  });

  it("PLANTED: one paid line among drafts is enough — the run is not deletable", async () => {
    seedRun(["DRAFT", "DRAFT", "PAID"]);
    const out = await call();
    expect(out.status).toBe(409);
    expect(String(out.body.error)).toMatch(/1 paid line/);
    expect(deleted()).toBe(0);
  });

  it("PLANTED: a PROCESSED line is refused too, because the line's own rule already forbids deleting it", async () => {
    seedRun(["PROCESSED"]);
    const out = await call();
    expect(out.status).toBe(409);
    /*
     * THIS ASSERTION USED TO PIN A SENTENCE THAT WAS NOT TRUE. It read `toMatch(/back to draft/)`,
     * because the message said "Take the lines back to draft first" - and NOTHING IN THE SYSTEM PUTS A
     * PROCESSED LINE BACK TO DRAFT. No route, no screen, no service. The refusal named a way out that
     * does not exist, which is the "Save & send that never sends" fault in a 409, and the comment
     * directly above the code promised not to do exactly that.
     *
     * Found 17 November 2026 by a reader applying the un-record policy, in my own work from the night
     * before. The lesson is the second-order one: A TEST CAN PIN A LIE. This one made the untrue
     * sentence a requirement, so anybody who corrected the message would have been failed by it.
     *
     * So it now pins the opposite - the message must say there is no way back - and the negative is
     * asserted too, because that is the half that would have caught the original.
     */
    expect(String(out.body.error)).toMatch(/nothing can put a processed line back to draft/i);
    expect(
      String(out.body.error),
      "and it must not tell anyone to do something the system cannot do",
    ).not.toMatch(/Take the lines back to draft/i);
    expect(deleted()).toBe(0);
  });

  it("AND THE REFUSAL DOES NOT PROMISE A REVERSAL, because there is not one", async () => {
    // `payroll-money.service.ts` exports paySalaryLine, recoverSalaryAdvances, disburseSalaryAdvance
    // and cancelSalaryAdvance — and nothing that un-pays a line. His "reversed and visible" is the
    // right answer and it is unbuilt, so the message must not point at a route that does not exist.
    seedRun(["PAID"]);
    const out = await call();
    expect(String(out.body.error)).toMatch(/no way to un-pay a payroll line yet/);
  });

  it("a wholly draft run is still withdrawable, so the rule closed the hole and not the feature", async () => {
    seedRun(["DRAFT", "DRAFT"]);
    const out = await call();
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(deleted(), "a draft run may still be taken back").toBe(1);
  });

  it("and a run with no lines at all is withdrawable", async () => {
    seedRun([]);
    const out = await call();
    expect(out.status).toBe(200);
    expect(deleted()).toBe(1);
  });
});
