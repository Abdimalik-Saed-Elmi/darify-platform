import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Brief 11 section 11: round 7's decided-but-unbuilt association items, each with a test written to
 * FAIL on the parent (spike/b9-integration @ 4c4008d) and PASS after: R7-AS-6 (a budget is
 * cancellable through one append-only record, refused once a LevyRun exists) and R7-AS-1 (an
 * excluded Unit's shortfall appears on the association's OWN statement). FakePrisma with the
 * schema, through the real services (the same fixture as levy-run.b9.test.ts). Invented names.
 *
 * Whatever exists only after the build is imported inside its test, so on the parent each test
 * fails on its own rather than the file failing to load.
 */
const holder = vi.hoisted(() => ({ db: null as unknown as { asGlobalClient: Record<string | symbol, unknown> } }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => holder.db.asGlobalClient[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import * as svc from "./levy-run.service";

const C = "c1";
const A = "assoc1";
const STAFF = "staff-1";
const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
let db: FakePrisma;

type Own = { unitId: string; personId: string | null; ownerShare?: number | null; startDate?: Date; endDate?: Date | null; isActive?: boolean };

function seed(opts: { quotas?: number[]; owners?: Own[] } = {}) {
  const quotas = opts.quotas ?? [5000, 5000];
  db.seed("company", { id: C, currency: "USD", name: "Invented Owners Co" });
  db.seed("association", { id: A, companyId: C, name: "Waberi Heights Owners", periodApportionment: "WHOLE_PERIOD", isDeleted: false });
  quotas.forEach((bp, i) => {
    const unitId = `u${i + 1}`;
    db.seed("unit", { id: unitId, companyId: C, unitNumber: `W-${i + 1}`, floorNumber: i, isDeleted: false });
    db.seed("assocUnit", { companyId: C, associationId: A, unitId, effectiveFrom: day(2025, 1, 1), effectiveTo: null });
    db.seed("participationQuota", { companyId: C, associationId: A, unitId, basisPoints: bp, effectiveFrom: day(2025, 1, 1), effectiveTo: null });
  });
  const owners = opts.owners ?? quotas.map((_, i) => ({ unitId: `u${i + 1}`, personId: `p${i + 1}` }));
  for (const o of owners) {
    db.seed("ownership", {
      companyId: C, unitId: o.unitId, ownerId: `user-${o.personId}`, personId: o.personId, ownerShare: o.ownerShare === undefined ? 10_000 : o.ownerShare,
      startDate: o.startDate ?? day(2024, 1, 1), endDate: o.endDate ?? null, isActive: o.isActive ?? true, isDeleted: false,
    });
  }
  db.seed("booksSettings", { companyId: C, booksStartDate: day(2026, 1, 1) });
  db.seed("companySettings", { companyId: C, invoiceDueDay: 10 });
}

const budget = (m: number, totalMinor: number, periodMonths = 1) =>
  svc.createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, m, 1), totalMinor, periodMonths, createdById: STAFF });
const run = (m: number) => svc.runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, m, 1), createdById: STAFF });
const billed = (levies: { personId: string; amountMinor: number }[]) =>
  Object.fromEntries([...levies].sort((a, b) => a.personId.localeCompare(b.personId)).map((l) => [l.personId, l.amountMinor]));

beforeEach(() => {
  db = new FakePrisma({ schema: true });
  holder.db = db;
});

// ------------------------------------------------------------------ R7-AS-6

describe("R7-AS-6: a budget keyed to the wrong period is cancellable through one append-only record", () => {
  const REASON = "Keyed to March; the committee approved this budget for April";

  it("R7-AS-6: the cancellation is attributed, dated and reasoned; it releases the months, so the period can be budgeted again and run", async () => {
    const { cancelAssocBudget, listAssocBudgets } = await import("./levy-run.service");
    seed();
    const wrong = await budget(3, 100_000);
    // The months are claimed: a second March budget is refused (A1 C-3, unchanged).
    await expect(budget(3, 120_000)).rejects.toThrow(/overlaps/);
    const out = await cancelAssocBudget({ companyId: C, associationId: A, budgetId: wrong.id, reason: REASON, cancelledById: STAFF });
    expect(out.releasedMonths).toBe(1);
    expect(out.cancellation).toMatchObject({ companyId: C, associationId: A, budgetId: wrong.id, reason: REASON, cancelledById: STAFF, totalMinor: 100_000 });
    expect(out.cancellation.cancelledAt).toBeInstanceOf(Date);
    expect(out.cancellation.periodStart.toISOString()).toBe("2026-03-01T00:00:00.000Z");
    // Append-only: the budget row is untouched, the months are released, the record stands beside it.
    expect(db.all("assocBudget").map((b) => [b.id, b.totalMinor])).toEqual([[wrong.id, 100_000]]);
    expect(db.all("assocBudgetMonth")).toEqual([]);
    expect(db.all("assocBudgetCancellation")).toHaveLength(1);
    // The right budget can now be created, and the run uses it.
    const right = await budget(3, 120_000);
    expect(db.all("assocBudgetMonth").map((m) => [m.month, m.budgetId])).toEqual([["2026-03", right.id]]);
    const result = await run(3);
    expect(result.status).toBe("CREATED");
    expect(result.run.budgetId).toBe(right.id);
    expect(billed(result.levies)).toEqual({ p1: 60_000, p2: 60_000 });
    // The list shows both, the cancelled one with its record.
    const listed = await listAssocBudgets(C, A);
    expect(listed.map((b) => [b.id, b.cancellation?.reason ?? null])).toEqual([
      [wrong.id, REASON],
      [right.id, null],
    ]);
  });

  it("R7-AS-6: a cancelled budget is no budget: the run and an exclusion for its period are refused by name", async () => {
    const { cancelAssocBudget } = await import("./levy-run.service");
    seed();
    const b = await budget(3, 100_000);
    await cancelAssocBudget({ companyId: C, associationId: A, budgetId: b.id, reason: REASON, cancelledById: STAFF });
    await expect(run(3)).rejects.toThrow(/cancelled on \d{4}-\d{2}-\d{2}/);
    await expect(
      svc.recordLevyExclusion({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), unitIds: ["u1"], reason: "No owner until the sale completes", excludedById: STAFF }),
    ).rejects.toThrow(/cancelled on/);
    expect(db.all("levyRun")).toEqual([]);
  });

  it("R7-AS-6: refused once a LevyRun exists against the budget, and nothing is released", async () => {
    const { cancelAssocBudget } = await import("./levy-run.service");
    seed();
    const b = await budget(3, 100_000);
    await run(3);
    await expect(cancelAssocBudget({ companyId: C, associationId: A, budgetId: b.id, reason: REASON, cancelledById: STAFF })).rejects.toThrow(/Levies were issued against this budget/);
    expect(db.all("assocBudgetCancellation")).toEqual([]);
    expect(db.all("assocBudgetMonth")).toHaveLength(1);
  });

  it("R7-AS-6: refused a second time, without a reason, unattributed, or for another association's budget", async () => {
    const { cancelAssocBudget, BUDGET_CANCELLATION_REASON_MIN } = await import("./levy-run.service");
    seed();
    db.seed("association", { id: "assoc2", companyId: C, name: "Other Invented Owners", periodApportionment: "WHOLE_PERIOD", isDeleted: false });
    const b = await budget(3, 100_000);
    await expect(cancelAssocBudget({ companyId: C, associationId: A, budgetId: b.id, reason: "typo", cancelledById: STAFF })).rejects.toThrow(new RegExp(`at least ${BUDGET_CANCELLATION_REASON_MIN}`));
    await expect(cancelAssocBudget({ companyId: C, associationId: A, budgetId: b.id, reason: REASON, cancelledById: null })).rejects.toThrow(/signed-in user/);
    await expect(cancelAssocBudget({ companyId: C, associationId: "assoc2", budgetId: b.id, reason: REASON, cancelledById: STAFF })).rejects.toThrow(/Budget not found/);
    await cancelAssocBudget({ companyId: C, associationId: A, budgetId: b.id, reason: REASON, cancelledById: STAFF });
    await expect(cancelAssocBudget({ companyId: C, associationId: A, budgetId: b.id, reason: REASON, cancelledById: STAFF })).rejects.toThrow(/already cancelled/);
    expect(db.all("assocBudgetCancellation")).toHaveLength(1);
  });

  it("R7-AS-6: a multi-month budget releases every month it claimed", async () => {
    const { cancelAssocBudget } = await import("./levy-run.service");
    seed();
    const q = await budget(4, 300_000, 3);
    expect(db.all("assocBudgetMonth").map((m) => m.month)).toEqual(["2026-04", "2026-05", "2026-06"]);
    const out = await cancelAssocBudget({ companyId: C, associationId: A, budgetId: q.id, reason: REASON, cancelledById: STAFF });
    expect(out.releasedMonths).toBe(3);
    expect(db.all("assocBudgetMonth")).toEqual([]);
    await budget(5, 100_000); // May is free again
  });
});

// ------------------------------------------------------------------ R7-AS-1

describe("R7-AS-1: an excluded Unit's shortfall appears on the association's own statement", () => {
  const unowned = () => seed({ quotas: [5000, 3000, 2000], owners: [{ unitId: "u1", personId: "p1" }, { unitId: "u2", personId: "p2" }] });
  const march = { from: day(2026, 3, 1), to: new Date("2026-03-31T23:59:59.999Z") };

  it("R7-AS-1: the March statement carries the exclusion as its own shortfall line (Unit, days, reason, who), and the totals tie", async () => {
    const { getAssociationStatement } = await import("./association-statement.service");
    unowned();
    await budget(3, 100_000);
    await svc.recordLevyExclusion({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), unitIds: ["u3"], reason: "New flat, no owner until the sale completes", excludedById: STAFF });
    const out = await run(3);
    expect(out.run.excludedMinor).toBe(20_000);

    const s = await getAssociationStatement({ companyId: C, associationId: A, ...march, now: day(2026, 4, 2) });
    expect(s.association).toMatchObject({ id: A, name: "Waberi Heights Owners" });
    expect(s.currency).toBe("USD");
    expect(s.runs).toHaveLength(1);
    expect(s.runs[0]).toMatchObject({ runId: out.run.id, status: "ISSUED", budgetMinor: 100_000, leviedMinor: 80_000, levyCount: 2, excludedMinor: 20_000 });
    expect(s.shortfall.lines).toEqual([
      expect.objectContaining({
        kind: "EXCLUSION_SHORTFALL",
        runId: out.run.id,
        unitId: "u3",
        unitNumber: "W-3",
        reason: "New flat, no owner until the sale completes",
        excludedById: STAFF,
        days: [{ fromDay: "2026-03-01", toDay: "2026-03-31" }],
        amountMinor: 20_000,
      }),
    ]);
    expect(s.shortfall.lines[0].description).toContain("Unit W-3");
    expect(s.shortfall.lines[0].description).toContain("200.00 USD levied on nobody");
    expect(s.shortfall.lines[0].description).toContain("New flat, no owner until the sale completes");
    expect(s.shortfall.totalMinor).toBe(20_000);
    expect(s.shortfall.note).toMatch(/short of its budget by 200\.00 USD/);
    expect(s.totals).toEqual({ budgetedMinor: 100_000, leviedMinor: 80_000, shortfallMinor: 20_000, receivedMinor: 0 });
    // budgeted = levied + shortfall: the statement says exactly what the fund did not receive.
    expect(s.totals.leviedMinor + s.totals.shortfallMinor).toBe(s.totals.budgetedMinor);
  });

  it("R7-AS-1: with nothing excluded there is no shortfall line and no note; a run outside the period is not on it", async () => {
    const { getAssociationStatement } = await import("./association-statement.service");
    seed();
    await budget(2, 50_000);
    await budget(3, 100_000);
    await run(2);
    await run(3);
    const s = await getAssociationStatement({ companyId: C, associationId: A, ...march });
    expect(s.runs.map((r) => [r.periodStart.slice(0, 10), r.budgetMinor, r.leviedMinor])).toEqual([["2026-03-01", 100_000, 100_000]]);
    expect(s.shortfall).toEqual({ totalMinor: 0, lines: [], note: null });
    expect(s.totals).toEqual({ budgetedMinor: 100_000, leviedMinor: 100_000, shortfallMinor: 0, receivedMinor: 0 });
  });

  it("R7-AS-1: an unknown association is refused", async () => {
    const { getAssociationStatement } = await import("./association-statement.service");
    seed();
    await expect(getAssociationStatement({ companyId: C, associationId: "nope", ...march })).rejects.toThrow(/Association not found/);
  });
});
