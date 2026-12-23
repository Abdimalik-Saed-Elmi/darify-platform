import { beforeEach, describe, expect, it, vi } from "vitest";

const holder = vi.hoisted(() => ({ db: null as unknown as { asGlobalClient: Record<string | symbol, unknown> } }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => holder.db.asGlobalClient[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { createAssocBudget, listLevies, runLevyRun } from "./levy-run.service";

/**
 * The levy run on FakePrisma (schema mode: defaults and @@unique enforced, the
 * retrying runner's P2034 device exercised). The same run on a real mongod is
 * levy-run.mongo.test.ts.
 */

const C = "c1";
const A = "assoc1";
// brief 9 AS (A1 C-8): levy periods are UTC days.
const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
let db: FakePrisma;

function seedAssociation(opts: { quotas?: number[]; joint?: boolean; booksStart?: Date | null; mode?: "WHOLE_PERIOD" | "PRO_RATA" } = {}) {
  const quotas = opts.quotas ?? [3333, 3333, 3334];
  db.seed("association", { id: A, companyId: C, name: "Waberi Heights Owners", periodApportionment: opts.mode ?? "WHOLE_PERIOD", isDeleted: false });
  quotas.forEach((bp, i) => {
    const unitId = `u${i + 1}`;
    db.seed("assocUnit", { companyId: C, associationId: A, unitId, effectiveFrom: day(2025, 1, 1), effectiveTo: null });
    db.seed("participationQuota", { companyId: C, associationId: A, unitId, basisPoints: bp, effectiveFrom: day(2025, 1, 1), effectiveTo: null });
    const owners = opts.joint && i === 2 ? ["p3", "p4"] : [`p${i + 1}`];
    for (const personId of owners) {
      db.seed("ownership", {
        companyId: C, unitId, ownerId: `user-${personId}`, personId, ownerShare: 10_000 / owners.length,
        startDate: day(2024, 1, 1), endDate: null, isActive: true, isDeleted: false,
      });
    }
  });
  if (opts.booksStart !== null) db.seed("booksSettings", { companyId: C, booksStartDate: opts.booksStart ?? day(2026, 1, 1) });
  db.seed("companySettings", { companyId: C, invoiceDueDay: 10 });
}

const entries = () => db.all("journalEntry");
const lines = () => db.all("journalLine");
const accountKind = (id: unknown) => db.all("ledgerAccount").find((a) => a.id === id)!.kind;
const sumMinor = (xs: Record<string, unknown>[]) => xs.reduce((s, x) => s + (x.amountMinor as number), 0);
const cents = (n: unknown) => Math.round((n as number) * 100);

beforeEach(() => {
  db = new FakePrisma({ schema: true });
  holder.db = db;
});

describe("runLevyRun: one Levy per Owner per Unit, numbered and posted", () => {
  it("a budget of 1,000.01 over quotas 3333/3333/3334, Unit 3 jointly owned 50/50", async () => {
    seedAssociation({ joint: true });
    await createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), totalMinor: 100_001 });
    const out = await runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, 3, 1) });

    expect(out.status).toBe("CREATED");
    // Stage 1: 100001 × 0.3333 = 33330.3333 (×2) and × 0.3334 = 33340.3334 -> floors 33330, 33330, 33340
    // (sum 100000); the one cent left goes to the largest fraction, .3334: Unit 3 = 33341.
    // Stage 2: Unit 3's 33341 split 50/50 -> 16671 (the residual cent, p3 first in rotation) + 16670 (p4).
    expect(out.levies.map((l) => [l.unitId, l.personId, l.amountMinor, l.residualMinor])).toEqual([
      ["u1", "p1", 33_330, 0],
      ["u2", "p2", 33_330, 0],
      ["u3", "p3", 16_671, 1],
      ["u3", "p4", 16_670, 0],
    ]);
    expect(sumMinor(out.levies)).toBe(100_001);
    expect(out.levies.map((l) => l.levyNumber)).toEqual(["LVY-2026-00001", "LVY-2026-00002", "LVY-2026-00003", "LVY-2026-00004"]);
    expect(out.levies.every((l) => (l.dueDate as Date).getTime() === day(2026, 3, 10).getTime())).toBe(true);
    expect(out.run).toMatchObject({ totalMinor: 100_001, levyCount: 4, residualHistory: { units: ["u3"], owners: { u3: ["p3"] } } });
  });

  it("every Levy posts one balanced entry: Dr Levies Receivable / Cr Fund, never income", async () => {
    seedAssociation({ joint: true });
    await createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), totalMinor: 100_001 });
    const out = await runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, 3, 1) });

    expect(entries()).toHaveLength(4);
    for (const levy of out.levies) {
      const entry = entries().find((e) => e.sourceType === "ASSOC_LEVY" && e.sourceId === levy.id)!;
      // A7: in the association's Book, not the Company's (bookRef null).
      expect(entry).toMatchObject({ postingKey: `${C}:ASSOC_LEVY:${levy.id}`, date: day(2026, 3, 1), bookRef: `assoc:${A}` });
      const ls = lines().filter((l) => l.journalEntryId === entry.id);
      expect(ls).toHaveLength(2);
      const [dr, cr] = ls;
      expect([cents(dr.debit), cents(dr.credit), accountKind(dr.ledgerAccountId)]).toEqual([levy.amountMinor, 0, "ASSET"]);
      expect([cents(cr.debit), cents(cr.credit), accountKind(cr.ledgerAccountId)]).toEqual([0, levy.amountMinor, "LIABILITY"]);
      expect(dr.unitId).toBe(levy.unitId);
      expect(cents(entry.totalAmount)).toBe(levy.amountMinor);
    }
    const debits = lines().reduce((s, l) => s + cents(l.debit), 0);
    const credits = lines().reduce((s, l) => s + cents(l.credit), 0);
    expect(debits).toBe(100_001);
    expect(credits).toBe(100_001);
    expect(lines().some((l) => accountKind(l.ledgerAccountId) === "REVENUE")).toBe(false);
    expect(db.all("ledgerAccount").every((a) => a.bookRef === `assoc:${A}`)).toBe(true);
  });

  it("is idempotent per association per period: a second run creates nothing and posts nothing", async () => {
    seedAssociation();
    await createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), totalMinor: 99_999 });
    const first = await runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, 3, 1) });
    const counts = () => ["levyRun", "levy", "journalEntry", "journalLine", "ledgerAccount"].map((m) => db.all(m).length);
    const counter = () => db.all("documentNumberCounter").map((c) => c.lastNumber);
    const before = { counts: counts(), counter: counter() };

    const second = await runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, 3, 1) });
    expect(second.status).toBe("EXISTS");
    expect(second.run.id).toBe(first.run.id);
    expect(second.levies.map((l) => l.id)).toEqual(first.levies.map((l) => l.id));
    expect({ counts: counts(), counter: counter() }).toEqual(before);
  });

  it("two runs at once: one creates, the other returns it; one set of Levies and postings", async () => {
    seedAssociation();
    await createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), totalMinor: 10_000 });
    const [a, b] = await Promise.all([
      runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, 3, 1) }),
      runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, 3, 1) }),
    ]);
    // brief 9 AS (A1 C-9): the loser is told IN_PROGRESS while the winner is still issuing, EXISTS once it is ISSUED.
    const [first, second] = [a.status, b.status].sort();
    expect(first).toBe("CREATED");
    expect(["EXISTS", "IN_PROGRESS"]).toContain(second);
    expect(db.all("levyRun")).toHaveLength(1);
    expect(db.all("levy")).toHaveLength(3);
    expect(entries()).toHaveLength(3);
  });

  it("an interrupted run resumes from its stored plan: only the missing Levy is issued, exactly once", async () => {
    seedAssociation();
    await createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), totalMinor: 10_001 });
    const first = await runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, 3, 1) });
    // Simulate a crash after two of three Levies: drop the third Levy with its entry and lines, run back to ISSUING.
    const lost = first.levies[2];
    const entry = entries().find((e) => e.sourceId === lost.id)!;
    const drop = (model: string, keep: (d: Record<string, unknown>) => boolean) => {
      const list = db.all(model);
      list.splice(0, list.length, ...list.filter(keep));
    };
    drop("levy", (d) => d.id !== lost.id);
    drop("journalLine", (d) => d.journalEntryId !== entry.id);
    drop("journalEntry", (d) => d.id !== entry.id);
    db.all("levyRun")[0].status = "ISSUING";

    const resumed = await runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, 3, 1) });
    expect(resumed.status).toBe("RESUMED");
    expect(resumed.run.status).toBe("ISSUED");
    expect(resumed.levies.map((l) => [l.unitId, l.amountMinor])).toEqual(first.levies.map((l) => [l.unitId, l.amountMinor]));
    expect(sumMinor(resumed.levies)).toBe(10_001);
    expect(entries()).toHaveLength(3);
    // The lost number is a gap, never reused (M3's rule): the re-issued Levy takes the next one.
    expect(resumed.levies.map((l) => l.levyNumber)).toEqual(["LVY-2026-00001", "LVY-2026-00002", "LVY-2026-00004"]);
    expect((await runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, 3, 1) })).status).toBe("EXISTS");
  });

  it("a zero budget: the run is recorded, no Levy and no posting", async () => {
    seedAssociation();
    await createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), totalMinor: 0 });
    const out = await runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, 3, 1) });
    expect(out).toMatchObject({ status: "CREATED", levies: [], run: { levyCount: 0, totalMinor: 0 } });
    expect(entries()).toHaveLength(0);
    expect(db.all("documentNumberCounter")).toHaveLength(0);
  });

  it("the next period's tied cent rotates from the recorded history", async () => {
    seedAssociation({ quotas: [5000, 5000] });
    const takers: string[] = [];
    for (const m of [3, 4, 5, 6]) {
      await createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, m, 1), totalMinor: 10_001 });
      const out = await runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, m, 1) });
      expect(sumMinor(out.levies)).toBe(10_001);
      takers.push(...out.levies.filter((l) => l.amountMinor === 5001).map((l) => l.unitId as string));
    }
    expect(takers).toEqual(["u1", "u2", "u1", "u2"]);
    // Numbers continue across periods from the one LEVY counter for the year.
    expect((await listLevies({ companyId: C, associationId: A })).map((l) => l.levyNumber).at(-1)).toBe("LVY-2026-00008");
  });

  it("each association numbers its own Levies: kind ASSOC_LEVY, period <associationId>:<year> (A6)", async () => {
    seedAssociation({ quotas: [10_000] });
    db.seed("association", { id: "assoc2", companyId: C, name: "Bakara Plaza Owners", periodApportionment: "WHOLE_PERIOD", isDeleted: false });
    db.seed("assocUnit", { companyId: C, associationId: "assoc2", unitId: "v1", effectiveFrom: day(2025, 1, 1), effectiveTo: null });
    db.seed("participationQuota", { companyId: C, associationId: "assoc2", unitId: "v1", basisPoints: 10_000, effectiveFrom: day(2025, 1, 1), effectiveTo: null });
    db.seed("ownership", { companyId: C, unitId: "v1", ownerId: "user-q", personId: "q1", ownerShare: 10_000, startDate: day(2024, 1, 1), endDate: null, isActive: true, isDeleted: false });
    for (const id of [A, "assoc2"]) {
      await createAssocBudget({ companyId: C, associationId: id, periodStart: day(2026, 3, 1), totalMinor: 700 });
      const out = await runLevyRun({ companyId: C, associationId: id, periodStart: day(2026, 3, 1) });
      expect(out.levies.map((l) => l.levyNumber)).toEqual(["LVY-2026-00001"]);
    }
    expect(db.all("documentNumberCounter").map((c) => [c.kind, c.period, c.lastNumber])).toEqual([
      ["ASSOC_LEVY", `${A}:2026`, 1],
      ["ASSOC_LEVY", "assoc2:2026", 1],
    ]);
  });

  it("the counter starts above a LVY number already held (the floor, as M2/M3)", async () => {
    seedAssociation({ quotas: [10_000] });
    db.seed("levy", { companyId: C, associationId: A, levyRunId: "r0", unitId: "x", personId: "y", levyNumber: "LVY-2026-00041", amountMinor: 1, residualMinor: 0, basisPoints: 1, ownerWeight: 1, dueDate: day(2026, 1, 1), periodStart: day(2026, 1, 1), periodEnd: day(2026, 1, 31) });
    await createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), totalMinor: 500 });
    const out = await runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, 3, 1) });
    expect(out.levies.map((l) => l.levyNumber)).toEqual(["LVY-2026-00042"]);
  });
});

describe("runLevyRun refuses, and writes nothing, when the levy cannot be right", () => {
  const nothingWritten = () => {
    expect(db.all("levyRun")).toHaveLength(0);
    expect(db.all("levy")).toHaveLength(0);
    expect(entries()).toHaveLength(0);
  };

  it("no Books Start Date: a Levy is never left without its Journal Entry", async () => {
    seedAssociation({ booksStart: null });
    await createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), totalMinor: 100 });
    await expect(runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, 3, 1) })).rejects.toThrow(/Books Start Date/);
    nothingWritten();
  });

  it("a period before the Books Start Date", async () => {
    seedAssociation({ booksStart: day(2026, 6, 1) });
    await createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), totalMinor: 100 });
    await expect(runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, 3, 1) })).rejects.toThrow(/before the Books Start Date/);
    nothingWritten();
  });

  it("quotas that do not sum to 10000", async () => {
    seedAssociation({ quotas: [5000, 4999] });
    await createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), totalMinor: 100 });
    await expect(runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, 3, 1) })).rejects.toThrow(/add up to 99.99%/);
    nothingWritten();
  });

  it("no budget for the period", async () => {
    seedAssociation();
    await expect(runLevyRun({ companyId: C, associationId: A, periodStart: day(2026, 3, 1) })).rejects.toThrow(/No budget/);
    nothingWritten();
  });

  it("another Company's association", async () => {
    seedAssociation();
    await expect(runLevyRun({ companyId: "c2", associationId: A, periodStart: day(2026, 3, 1) })).rejects.toThrow(/Association not found/);
  });
});

describe("createAssocBudget", () => {
  it("takes the period from PM's calendar windows, one budget per period", async () => {
    seedAssociation();
    const q = await createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, 4, 1), periodMonths: 3, totalMinor: 300_000 });
    expect([q.periodStart, q.periodEnd]).toEqual([day(2026, 4, 1), day(2026, 6, 30)]);
    await expect(createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, 4, 1), totalMinor: 1 })).rejects.toThrow(/overlaps the association's budget/);
  });

  it("refuses a period that does not start a billing window, and a non-integer amount", async () => {
    seedAssociation();
    await expect(createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, 3, 15), totalMinor: 1 })).rejects.toThrow(/first day/);
    await expect(createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, 5, 1), periodMonths: 3, totalMinor: 1 })).rejects.toThrow(/first day/);
    await expect(createAssocBudget({ companyId: C, associationId: A, periodStart: day(2026, 3, 1), totalMinor: 10.5 })).rejects.toThrow(/whole number/);
  });
});
