import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
const holder = vi.hoisted(() => ({
  db: null as unknown as { asGlobalClient: Record<string | symbol, unknown> },
  /** Ledger D2: a hook on the global client's models, to run something at a chosen read (the reviewer's probe). */
  wrap: null as null | ((prop: string | symbol, v: unknown) => unknown),
}));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => { const v = holder.db.asGlobalClient[prop]; return holder.wrap ? holder.wrap(prop, v) : v; } }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import type { TransactionRunner } from "@/services/financial/cash-and-bank-posting.service";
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
    expect(s.totals).toEqual({ budgetedMinor: 100_000, leviedMinor: 80_000, shortfallMinor: 20_000, notYetIssuedMinor: 0, receivedMinor: 0 });
    // budgeted = levied + shortfall: the statement says exactly what the fund did not receive.
    expect(s.totals.leviedMinor + s.totals.shortfallMinor).toBe(s.totals.budgetedMinor);
    expect(s.runs[0]).toMatchObject({ unissuedMinor: 0, incomplete: false });
    expect(s.notYetIssued).toEqual({ totalMinor: 0, lines: [], note: null });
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
    expect(s.totals).toEqual({ budgetedMinor: 100_000, leviedMinor: 100_000, shortfallMinor: 0, notYetIssuedMinor: 0, receivedMinor: 0 });
  });

  it("R7-AS-1: an unknown association is refused", async () => {
    const { getAssociationStatement } = await import("./association-statement.service");
    seed();
    await expect(getAssociationStatement({ companyId: C, associationId: "nope", ...march })).rejects.toThrow(/Association not found/);
  });

  // ----- ledger review D4 -----
  const issuingRun = (opts: { status?: string; issuedMinor?: number; excludedMinor?: number } = {}) => {
    db.seed("levyRun", {
      id: "run1", companyId: C, associationId: A, budgetId: "b1", periodStart: day(2026, 3, 1), periodEnd: day(2026, 3, 31), totalMinor: 100_000, levyCount: 2, dueDate: day(2026, 3, 10),
      status: opts.status ?? "ISSUING", plannedLevies: [], residualHistory: {}, unitAllocations: [], exclusions: [], excludedMinor: opts.excludedMinor ?? 0,
    });
    db.seed("levy", {
      companyId: C, associationId: A, levyRunId: "run1", unitId: "u1", personId: "p1", levyNumber: "LVY-2026-00001", amountMinor: opts.issuedMinor ?? 50_000, residualMinor: 0,
      basisPoints: 5000, ownerWeight: 10000, dueDate: day(2026, 3, 10), periodStart: day(2026, 3, 1), periodEnd: day(2026, 3, 31),
    });
  };

  it("D4: an ISSUING run's unissued Levies are 'not yet issued' on their own line, marked incomplete, and are no shortfall", async () => {
    const { getAssociationStatement } = await import("./association-statement.service");
    seed();
    issuingRun();
    const s = await getAssociationStatement({ companyId: C, associationId: A, ...march });
    expect(s.totals).toEqual({ budgetedMinor: 100_000, leviedMinor: 50_000, shortfallMinor: 0, notYetIssuedMinor: 50_000, receivedMinor: 0 });
    expect(s.shortfall).toEqual({ totalMinor: 0, lines: [], note: null });
    expect(s.runs[0]).toMatchObject({ runId: "run1", status: "ISSUING", budgetMinor: 100_000, leviedMinor: 50_000, excludedMinor: 0, unissuedMinor: 50_000, incomplete: true });
    expect(s.notYetIssued.totalMinor).toBe(50_000);
    expect(s.notYetIssued.lines).toEqual([
      expect.objectContaining({ kind: "NOT_YET_ISSUED", runId: "run1", status: "ISSUING", plannedCount: 2, issuedCount: 1, amountMinor: 50_000 }),
    ]);
    expect(s.notYetIssued.lines[0].description).toMatch(/1 of 2 planned Levies posted, 500\.00 USD of its budget not yet issued\. This is not a shortfall/);
    expect(s.notYetIssued.note).toMatch(/not a shortfall/);
    // The identity the statement now asserts: budgeted = levied + shortfall + not yet issued.
    expect(s.totals.leviedMinor + s.totals.shortfallMinor + s.totals.notYetIssuedMinor).toBe(s.totals.budgetedMinor);
  });

  it("D4: the shortfall reconciles to the recorded exclusions, so a run whose record and Levies disagree is refused, not stated", async () => {
    const { getAssociationStatement } = await import("./association-statement.service");
    seed();
    issuingRun({ status: "ISSUED" }); // ISSUED, yet 50 000 of 100 000 is neither levied nor excluded
    await expect(getAssociationStatement({ companyId: C, associationId: A, ...march })).rejects.toThrow(/does not reconcile: budget 100000, levied 50000, excluded 0/);
    db = new FakePrisma({ schema: true });
    holder.db = db;
    seed();
    issuingRun({ status: "ISSUED", issuedMinor: 120_000 }); // levied more than the budget
    await expect(getAssociationStatement({ companyId: C, associationId: A, ...march })).rejects.toThrow(/does not reconcile/);
  });
});

// ------------------------------------------------------------------ ledger review D2, D3 (R7-AS-6)

describe("ledger D2/D3 (R7-AS-6): a cancellation and a levy run of one budget cannot both commit", () => {
  const REASON = "Keyed to March; the committee approved this budget for April";
  const cancel = (budgetId: string, client?: TransactionRunner) =>
    svc.cancelAssocBudget({ companyId: C, associationId: A, budgetId, reason: REASON, cancelledById: STAFF }, client ? { client } : {});
  const runWith = (client: TransactionRunner) => svc.runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), createdById: STAFF }, { client });
  const months = () => db.all("assocBudgetMonth").map((m) => [m.month, m.budgetId, m.levyRunId ?? null]);

  /**
   * A runner whose FIRST transaction stops after its work and before it commits, until `release` is
   * called; `held` resolves when it has stopped. Later transactions on the same runner pass straight
   * through. FakePrisma's runner gives each transaction its own snapshot and aborts a commit whose base
   * has moved (P2034), as MongoDB does; withCashAndBankTransaction then re-runs the work.
   */
  function heldRunner() {
    let release!: () => void;
    let reached!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const held = new Promise<void>((resolve, reject) => {
      reached = resolve;
      setTimeout(() => reject(new Error("the first transaction was never reached")), 2_000);
    });
    let first = true;
    const client: TransactionRunner = {
      $transaction: (work) =>
        db.runner.$transaction(async (tx) => {
          const out = await work(tx);
          if (first) {
            first = false;
            reached();
            await gate;
          }
          return out;
        }),
    };
    return { client, held, release };
  }

  afterEach(() => {
    holder.wrap = null;
  });

  it("D2: a cancellation that commits while the run is planning: the run refuses and posts nothing; the replacement budget's run is its own (the reviewer's P-AS6-1)", async () => {
    seed();
    const b = await budget(3, 100_000);
    let fired = false;
    holder.wrap = (prop, v) => {
      if (prop !== "assocLevyExclusion" || fired) return v;
      const model = v as Record<string, (...a: unknown[]) => Promise<unknown>>;
      return new Proxy(model, {
        get: (t, p) =>
          p !== "findMany"
            ? (t as Record<string | symbol, unknown>)[p]
            : async (...a: unknown[]) => {
                if (!fired) {
                  fired = true;
                  await cancel(b.id);
                }
                return t.findMany(...a);
              },
      });
    };
    await expect(run(3)).rejects.toThrow(/cancelled/);
    holder.wrap = null;
    expect(fired).toBe(true);
    expect(db.all("assocBudgetCancellation").map((c) => c.budgetId)).toEqual([b.id]);
    // Nothing stands on the cancelled budget: no run, no Levy, no posting; the months are released.
    expect(db.all("levyRun")).toEqual([]);
    expect(db.all("levy")).toEqual([]);
    expect(db.all("journalEntry")).toEqual([]);
    expect(months()).toEqual([]);
    // The replacement budget's run is CREATED on the replacement, and claims its month.
    const b2 = await budget(3, 120_000);
    const again = await run(3);
    expect(again.status).toBe("CREATED");
    expect(again.run.budgetId).toBe(b2.id);
    expect(again.run.status).toBe("ISSUED");
    expect(again.levies.reduce((s, l) => s + l.amountMinor, 0)).toBe(120_000);
    expect(months()).toEqual([["2026-03", b2.id, again.run.id]]);
    await expect(run(3)).resolves.toMatchObject({ status: "EXISTS", run: { id: again.run.id, budgetId: b2.id } });
  });

  it("D2: the cancellation holds its transaction open while the run claims: the run commits, the cancellation is refused (no cancelled budget is levied)", async () => {
    seed();
    const b = await budget(3, 100_000);
    const h = heldRunner();
    const cancelling = cancel(b.id, h.client);
    cancelling.catch(() => undefined);
    await h.held; // the cancellation has written its record and deleted the months, uncommitted
    const out = await run(3); // the run claims the same months and commits first
    expect(out.status).toBe("CREATED");
    h.release();
    await expect(cancelling).rejects.toThrow(/Levies were issued against this budget/);
    expect(db.all("assocBudgetCancellation")).toEqual([]);
    expect(out.run.status).toBe("ISSUED");
    expect(out.levies).toHaveLength(2);
    expect(months()).toEqual([["2026-03", b.id, out.run.id]]);
  });

  it("D2: the run holds its claiming transaction open while the budget is cancelled: the cancellation commits, the run refuses and posts nothing", async () => {
    seed();
    const b = await budget(3, 100_000);
    const h = heldRunner();
    const running = runWith(h.client);
    running.catch(() => undefined);
    await h.held; // the run has created its LevyRun and written the months, uncommitted
    const cancelled = await cancel(b.id); // the cancellation deletes the same months and commits first
    expect(cancelled.releasedMonths).toBe(1);
    h.release();
    await expect(running).rejects.toThrow(/cancelled/);
    expect(db.all("levyRun")).toEqual([]);
    expect(db.all("levy")).toEqual([]);
    expect(db.all("journalEntry")).toEqual([]);
    expect(months()).toEqual([]);
  });

  it("D2: an ordinary run claims the budget's months with its id, and a 3-month budget's run claims all three", async () => {
    seed();
    const b = await budget(4, 90_000, 3);
    const out = await svc.runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, 4, 1), createdById: STAFF });
    expect(months()).toEqual([["2026-04", b.id, out.run.id], ["2026-05", b.id, out.run.id], ["2026-06", b.id, out.run.id]]);
    await expect(cancel(b.id)).rejects.toThrow(/Levies were issued/);
  });

  it("D3: two live budgets for one period (the month claims bypassed): the run and an exclusion are refused by name, nothing is picked", async () => {
    seed();
    const b1 = await budget(3, 100_000);
    db.seed("assocBudget", { id: "b-dup", companyId: C, associationId: A, periodStart: day(2026, 3, 1), periodEnd: day(2026, 3, 31), periodMonths: 1, totalMinor: 90_000, createdAt: new Date() });
    await expect(run(3)).rejects.toThrow(new RegExp(`2 live budgets for the period starting 2026-03-01 \\(${b1.id}, b-dup\\)`));
    await expect(
      svc.recordLevyExclusion({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), unitIds: ["u1"], reason: "Flat empty, no owner this month", excludedById: STAFF }),
    ).rejects.toThrow(/2 live budgets/);
    expect(db.all("levyRun")).toEqual([]);
    expect(db.all("assocLevyExclusion")).toEqual([]);
    // Cancel the duplicate: one live budget again, and the run goes through on it.
    await cancel("b-dup");
    const out = await run(3);
    expect(out.run.budgetId).toBe(b1.id);
  });
});
