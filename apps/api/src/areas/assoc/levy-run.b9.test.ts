import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const holder = vi.hoisted(() => ({ db: null as unknown as { asGlobalClient: Record<string | symbol, unknown> } }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => holder.db.asGlobalClient[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import * as svc from "./levy-run.service";

/**
 * Brief 9 AS: the A1 defects in C's levy run, and R6-B-1. Each test here failed on the parent
 * (9fad621); the report shows both runs. FakePrisma in schema mode (defaults, @@unique enforced).
 */

const C = "c1";
const A = "assoc1";
const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
let db: FakePrisma;

type Own = { unitId: string; personId: string | null; ownerShare?: number | null; startDate?: Date; endDate?: Date | null; isActive?: boolean };

function seed(opts: { quotas?: number[]; mode?: "WHOLE_PERIOD" | "PRO_RATA"; owners?: Own[] } = {}) {
  const quotas = opts.quotas ?? [5000, 5000];
  db.seed("association", { id: A, companyId: C, name: "Waberi Heights Owners", periodApportionment: opts.mode ?? "WHOLE_PERIOD", isDeleted: false });
  quotas.forEach((bp, i) => {
    const unitId = `u${i + 1}`;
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
  svc.createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, m, 1), totalMinor, periodMonths });
const run = (m: number) => svc.runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, m, 1) });
const billed = (levies: { personId: string; amountMinor: number }[]) =>
  Object.fromEntries([...levies].sort((a, b) => a.personId.localeCompare(b.personId)).map((l) => [l.personId, l.amountMinor]));
const nothingWritten = () => {
  for (const m of ["levyRun", "levy", "journalEntry", "journalLine"]) expect(db.all(m)).toHaveLength(0);
};

beforeEach(() => {
  db = new FakePrisma({ schema: true });
  holder.db = db;
});

describe("A1 C-2: the owners come from core ownersForPeriod (one implementation of the period rule)", () => {
  it("(a) two overlapping active 100% Ownerships are refused, not billed 50/50", async () => {
    seed({ quotas: [10_000], owners: [{ unitId: "u1", personId: "old" }, { unitId: "u1", personId: "new", startDate: day(2025, 6, 1) }] });
    await budget(3, 10_000);
    await expect(run(3)).rejects.toThrow(/SHARES_NOT_WHOLE/);
    nothingWritten();
  });

  it("(b) an inactive Ownership with no end date covers nothing: only the live Owner is billed", async () => {
    seed({ quotas: [10_000], owners: [{ unitId: "u1", personId: "gone", isActive: false }, { unitId: "u1", personId: "now", startDate: day(2025, 6, 1) }] });
    await budget(3, 10_000);
    const out = await run(3);
    expect(billed(out.levies)).toEqual({ now: 10_000 });
  });

  it("(c) a joint Ownership entered incompletely (5000 bp only) is refused, not billed 100.00 to one owner", async () => {
    seed({ quotas: [10_000], owners: [{ unitId: "u1", personId: "half", ownerShare: 5000 }] });
    await budget(3, 10_000);
    await expect(run(3)).rejects.toThrow(/SHARES_NOT_WHOLE/);
    nothingWritten();
  });

  it("(d) PRO_RATA, a sale timestamped 2026-03-16 13:00 UTC: the buyer owns the 16th (UTC days), 51.61 / 48.39", async () => {
    seed({
      quotas: [10_000],
      mode: "PRO_RATA",
      owners: [
        { unitId: "u1", personId: "seller", endDate: new Date("2026-03-16T13:00:00Z"), isActive: false },
        { unitId: "u1", personId: "buyer", startDate: new Date("2026-03-16T13:00:00Z") },
      ],
    });
    await budget(3, 10_000);
    const out = await run(3);
    expect(billed(out.levies)).toEqual({ buyer: 5161, seller: 4839 });
  });
});

describe("A1 C-3: budgets may not overlap", () => {
  it("a quarterly budget from January and a monthly budget for February: the second is refused", async () => {
    seed();
    await budget(1, 300_000, 3);
    await expect(budget(2, 100_000)).rejects.toThrow(/overlaps/);
    expect(db.all("assocBudget")).toHaveLength(1);
  });

  it("the run refuses a period overlapping another run's (the second line, for a budget written past the first)", async () => {
    seed();
    await budget(1, 300_000, 3);
    await run(1);
    // A February budget that reached the collection by another path than createAssocBudget.
    db.seed("assocBudget", { companyId: C, associationId: A, periodStart: day(2026, 2, 1), periodEnd: day(2026, 2, 28), periodMonths: 1, totalMinor: 100_000 });
    await expect(run(2)).rejects.toThrow(/overlaps the levy run/);
    expect(db.all("levyRun")).toHaveLength(1);
  });
});

describe("A1 C-4 and C-9: a run is ISSUED only when it issued its plan, and never silently incomplete", () => {
  it("a Levy number held where isTaken cannot see it: the run stays ISSUING, throws, and raises ASSOC_LEVY_RUN_INCOMPLETE", async () => {
    seed();
    // Another companyId holds LVY-2026-00001 in this association's (associationId, levyNumber) key space.
    db.seed("levy", {
      companyId: "other", associationId: A, levyRunId: "r-x", unitId: "ux", personId: "px", levyNumber: "LVY-2026-00001",
      amountMinor: 1, residualMinor: 0, basisPoints: 1, ownerWeight: 1, dueDate: day(2026, 1, 1), periodStart: day(2026, 1, 1), periodEnd: day(2026, 1, 31),
    });
    await budget(3, 60_000);
    await expect(run(3)).rejects.toThrow();
    const runs = db.all("levyRun");
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe("ISSUING");
    expect(db.all("postingFailure").map((f) => [f.operation, f.sourceId])).toEqual([["ASSOC_LEVY_RUN_INCOMPLETE", runs[0].id]]);
  });

  it("the loser of the claim race is told IN_PROGRESS, not EXISTS, while the winner is still issuing", async () => {
    seed();
    await budget(3, 60_000);
    // The winner's run, claimed and not finished.
    db.seed("levyRun", {
      companyId: C, associationId: A, budgetId: db.all("assocBudget")[0].id, periodStart: day(2026, 3, 1), periodEnd: day(2026, 3, 31),
      totalMinor: 60_000, levyCount: 2, dueDate: day(2026, 3, 10), status: "ISSUING", plannedLevies: [], residualHistory: { units: [], owners: {} }, unitAllocations: [],
    });
    // This caller looked before the winner's insert landed (the race window), then lost the insert.
    const real = db.asGlobalClient as unknown as Record<string, Record<string, (...a: unknown[]) => unknown>>;
    let first = true;
    holder.db = {
      asGlobalClient: new Proxy(real, {
        get(t, p) {
          if (p !== "levyRun") return t[p as string];
          return new Proxy(t.levyRun, {
            get(d, q) {
              if (q === "findFirst" && first) {
                first = false;
                return async () => null;
              }
              return d[q as string];
            },
          });
        },
      }),
    } as never;
    const out = await run(3);
    expect(out.status).toBe("IN_PROGRESS");
    expect(out.run.status).toBe("ISSUING");
  });
});

describe("A1 C-7: each Levy carries its whole basis", () => {
  it("quotas 3333/3333/3334 on 1.00: Unit 3's sole owner shows the stage-1 cent its Unit took", async () => {
    seed({ quotas: [3333, 3333, 3334] });
    await budget(3, 100);
    const out = await run(3);
    const u3 = out.levies.find((l) => l.unitId === "u3")!;
    expect(u3).toMatchObject({ amountMinor: 34, residualMinor: 0, unitAmountMinor: 34, unitResidualMinor: 1, ownerWeightTotal: 31 * 10_000 });
  });
});

describe("A1 C-8: levy periods are UTC days, whatever the server's zone", () => {
  const saved = process.env.TZ;
  afterEach(() => {
    process.env.TZ = saved;
  });

  it("at UTC+3, March's run is held from 2026-03-01T00:00Z, due 2026-03-10T00:00Z, numbered in 2026", async () => {
    process.env.TZ = "Africa/Mogadishu";
    seed();
    await budget(3, 10_000);
    const out = await run(3);
    expect(out.run.periodStart.toISOString()).toBe("2026-03-01T00:00:00.000Z");
    expect(out.run.periodEnd.toISOString()).toBe("2026-03-31T00:00:00.000Z");
    expect(out.run.dueDate.toISOString()).toBe("2026-03-10T00:00:00.000Z");
    expect(out.levies[0].levyNumber).toBe("LVY-2026-00001");
  });

  it("at UTC-5, a January budget is accepted and numbered in 2026 (not refused as 'not the first day')", async () => {
    process.env.TZ = "America/New_York";
    seed();
    await budget(1, 10_000);
    const out = await run(1);
    expect(out.run.periodStart.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(out.levies.map((l) => l.levyNumber)).toEqual(["LVY-2026-00001", "LVY-2026-00002"]);
  });
});

describe("R6-B-1: one unowned Unit does not stop the association's month, through a recorded exclusion", () => {
  const unowned = () => seed({ quotas: [5000, 3000, 2000], owners: [{ unitId: "u1", personId: "p1" }, { unitId: "u2", personId: "p2" }] });

  it("by default the run is still refused, naming the Unit", async () => {
    unowned();
    await budget(3, 100_000);
    await expect(run(3)).rejects.toThrow(/u3 UNOWNED 2026-03-01\.\.2026-03-31/);
    nothingWritten();
  });

  it("with an exclusion (reason, attribution) the others are billed, and the run's record shows the excluded Unit and amount", async () => {
    unowned();
    await budget(3, 100_000);
    await svc.recordLevyExclusion({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), unitIds: ["u3"], reason: "New flat, no owner until the sale completes", excludedById: "staff-1" });
    const out = await run(3);
    expect(billed(out.levies)).toEqual({ p1: 50_000, p2: 30_000 });
    expect(out.run.excludedMinor).toBe(20_000);
    expect(out.run.exclusions).toEqual([
      expect.objectContaining({ unitId: "u3", reason: "New flat, no owner until the sale completes", excludedById: "staff-1", amountMinor: 20_000, days: [{ fromDay: "2026-03-01", toDay: "2026-03-31" }] }),
    ]);
    // Σ Levies + excluded = budget, and the run is ISSUED.
    expect(out.levies.reduce((s, l) => s + l.amountMinor, 0) + (out.run.excludedMinor ?? 0)).toBe(100_000);
    expect(out.run.status).toBe("ISSUED");
  });

  it("PRO_RATA: only the unowned days are excluded; the owners still pay for theirs", async () => {
    seed({
      quotas: [10_000],
      mode: "PRO_RATA",
      owners: [
        { unitId: "u1", personId: "seller", endDate: day(2026, 3, 10), isActive: false },
        { unitId: "u1", personId: "buyer", startDate: day(2026, 3, 20) },
      ],
    });
    await budget(3, 31_000);
    await svc.recordLevyExclusion({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), unitIds: ["u1"], reason: "Gap between the sale and the transfer", excludedById: "staff-1" });
    const out = await run(3);
    // 31 days: seller 9 (1st-9th), unowned 10 (10th-19th), buyer 12 (20th-31st), at 1000 a day.
    expect(billed(out.levies)).toEqual({ buyer: 12_000, seller: 9_000 });
    expect(out.run.excludedMinor).toBe(10_000);
  });

  it("an exclusion needs a reason and an attribution, an unowned Unit, and comes before the run", async () => {
    unowned();
    await budget(3, 100_000);
    const base = { companyId: C, associationId: A, periodStart: day(2026, 3, 1), unitIds: ["u3"], reason: "New flat, no owner yet", excludedById: "staff-1" };
    await expect(svc.recordLevyExclusion({ ...base, reason: "x" })).rejects.toThrow(/reason/);
    await expect(svc.recordLevyExclusion({ ...base, excludedById: null })).rejects.toThrow(/attributed/);
    await expect(svc.recordLevyExclusion({ ...base, unitIds: ["u1"] })).rejects.toThrow(/has an Owner on every day/);
    expect(db.all("assocLevyExclusion")).toHaveLength(0);
  });

  it("SHARES_NOT_WHOLE cannot be excluded: wrong data is fixed, never skipped", async () => {
    seed({ quotas: [5000, 5000], owners: [{ unitId: "u1", personId: "p1" }, { unitId: "u2", personId: "half", ownerShare: 5000 }] });
    await budget(3, 100_000);
    await expect(
      svc.recordLevyExclusion({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), unitIds: ["u2"], reason: "Half the shares are missing", excludedById: "staff-1" }),
    ).rejects.toThrow(/only a Unit with no Owner/);
    await expect(run(3)).rejects.toThrow(/SHARES_NOT_WHOLE/);
  });
});
