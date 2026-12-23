import { describe, expect, it } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";
import { syncOwnershipHistory } from "@/business/core/unit-history.service";
import { unitHistoryDown, parseDownFlags } from "../../../scripts/phase0-step7-unit-history-down";

/**
 * Phase 0 step 7 DOWN (ADR-012: Unit Events are never deleted). The down script may remove only the
 * events the backfill wrote (origin BACKFILL). Events written by live code after the cutover
 * (LEASE_RENEWED, CORRECTION, OWNERSHIP_ENDED, LEASE_TERMINATED, ...) can't be recreated by any
 * backfill, so the script refuses while any exist, unless --include-live-events AND --confirm.
 */

type Ev = { id: string; type: string; origin?: string };

/** The slice of the client the down script uses: count on the delegate, and a raw delete. */
function fakeDb(events: Ev[]) {
  const matches = (e: Ev, where?: { origin?: string }) => !where || where.origin === undefined || e.origin === where.origin;
  const db = {
    events,
    unitEvent: {
      count: async (args?: { where?: { origin?: string } }) => events.filter((e) => matches(e, args?.where)).length,
    },
    $runCommandRaw: async (cmd: { delete: string; deletes: Array<{ q: Record<string, unknown>; limit: number }> }) => {
      expect(cmd.delete).toBe("core_unit_events");
      let n = 0;
      for (const d of cmd.deletes) {
        const q = d.q as { origin?: string };
        for (let i = events.length - 1; i >= 0; i--) {
          if (q.origin === undefined || events[i].origin === q.origin) {
            events.splice(i, 1);
            n++;
          }
        }
      }
      return { n, ok: 1 };
    },
  };
  return db;
}

const quiet = { log: () => {} };
const backfilled = (): Ev[] => [
  { id: "1", type: "OWNERSHIP_BEGAN", origin: "BACKFILL" },
  { id: "2", type: "LEASED", origin: "BACKFILL" },
];

describe("step 7 down: deletes only what the backfill wrote", () => {
  it("deletes every BACKFILL event when no live event exists", async () => {
    const db = fakeDb(backfilled());
    const r = await unitHistoryDown(db as never, { dryRun: false, ...quiet });
    expect(db.events).toEqual([]);
    expect(r).toMatchObject({ backfill: 2, live: 0, deleted: 2 });
  });

  it("refuses, and deletes nothing, when a live-written event exists", async () => {
    const live: Ev[] = [
      { id: "3", type: "LEASE_RENEWED", origin: "RECORDED" },
      { id: "4", type: "CORRECTION", origin: "RECORDED" },
    ];
    const db = fakeDb([...backfilled(), ...live]);
    await expect(unitHistoryDown(db as never, { dryRun: false, ...quiet })).rejects.toThrow(/2 live-written Unit Events/);
    expect(db.events).toHaveLength(4);
  });

  it("treats an event with no origin as live (the safe side)", async () => {
    const db = fakeDb([...backfilled(), { id: "5", type: "OWNERSHIP_ENDED" }]);
    await expect(unitHistoryDown(db as never, { dryRun: false, ...quiet })).rejects.toThrow(/1 live-written Unit Event/);
    expect(db.events).toHaveLength(3);
  });

  it("--include-live-events without --confirm prints the count and refuses", async () => {
    const lines: string[] = [];
    const db = fakeDb([...backfilled(), { id: "3", type: "LEASE_TERMINATED", origin: "RECORDED" }]);
    await expect(
      unitHistoryDown(db as never, { dryRun: false, includeLiveEvents: true, confirm: false, log: (m) => lines.push(m) }),
    ).rejects.toThrow(/--confirm/);
    expect(db.events).toHaveLength(3);
    expect(lines.join("\n")).toMatch(/1 live-written/);
  });

  it("--include-live-events --confirm deletes live events too, and says how many", async () => {
    const lines: string[] = [];
    const db = fakeDb([...backfilled(), { id: "3", type: "LEASE_RENEWED", origin: "RECORDED" }]);
    const r = await unitHistoryDown(db as never, { dryRun: false, includeLiveEvents: true, confirm: true, log: (m) => lines.push(m) });
    expect(db.events).toEqual([]);
    expect(r).toMatchObject({ backfill: 2, live: 1, deleted: 3 });
    expect(lines.join("\n")).toMatch(/1 live-written/);
  });

  it("a dry run deletes nothing and does not throw, even with live events", async () => {
    const db = fakeDb([...backfilled(), { id: "3", type: "CORRECTION", origin: "RECORDED" }]);
    const r = await unitHistoryDown(db as never, { dryRun: true, ...quiet });
    expect(db.events).toHaveLength(3);
    expect(r).toMatchObject({ backfill: 2, live: 1, deleted: 0, refused: true });
  });

  it("parses the flags", () => {
    expect(parseDownFlags(["--dry-run"], {})).toEqual({ dryRun: true, includeLiveEvents: false, confirm: false });
    expect(parseDownFlags(["--include-live-events", "--confirm"], {})).toEqual({ dryRun: false, includeLiveEvents: true, confirm: true });
    expect(parseDownFlags([], { DRY_RUN: "1" })).toMatchObject({ dryRun: true });
  });
});

describe("step 7 marker: the backfill writes origin BACKFILL, live code writes RECORDED", () => {
  const C = "000000000000000000000c01";
  function seed() {
    const fake = new FakePrisma({ schema: true });
    const unit = fake.seed("unit", { companyId: C, name: "U1" });
    const owner = fake.seed("user", { companyId: C, name: "Owner" });
    fake.seed("ownership", { companyId: C, unitId: unit.id, ownerId: owner.id, startDate: new Date("2024-01-01"), isActive: true, isDeleted: false });
    return { fake, db: fake.asGlobalClient, unitId: unit.id as string };
  }

  it("the backfill call marks its events BACKFILL", async () => {
    const { fake, db, unitId } = seed();
    await syncOwnershipHistory(db as never, unitId, { origin: "BACKFILL" });
    const events = fake.all("unitEvent");
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((e) => e.origin === "BACKFILL")).toBe(true);
  });

  it("a live write (no origin given) is RECORDED", async () => {
    const { fake, db, unitId } = seed();
    await syncOwnershipHistory(db as never, unitId);
    const events = fake.all("unitEvent");
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((e) => e.origin === "RECORDED")).toBe(true);
  });
});
