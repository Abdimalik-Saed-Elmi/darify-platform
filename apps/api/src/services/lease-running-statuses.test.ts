import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import {
  ENDED_LEASE_STATUSES,
  OCCUPYING_LEASE_STATUSES,
  RUNNING_LEASE_STATUSES,
  countActiveLeasesOnUnit,
} from "./lease.service";

/**
 * L4 and L1/L2 (the owner, 24 November 2026 05:45). THE DEFECT THIS PINS:
 *
 *   "A RENEWED lease today reports the unit VACANT, lets countActiveLeasesOnUnit permit a SECOND
 *    LEASE ON THE SAME UNIT ... A double-let is the worst defect found in this system: two tenants,
 *    one flat, both holding a contract the software issued."
 *
 * `status === "ACTIVE"` is not the question "is this lease running?". RENEWED is running. The two
 * questions are named and separate (L1):
 *
 *   "Has this lease ended?"            -> status only, ENDED_LEASE_STATUSES.
 *   "Is the tenant still in the unit?" -> moveOutDate ?? endDate.
 *
 * and the running set is the COMPUTED COMPLEMENT of the ended set, never a second hand-written list
 * (L2), with the partition test below so a status added next year lands in exactly one and cannot
 * land in neither.
 */

const C = "aaaaaaaaaaaaaaaaaaaaaaaa";
const UNIT = "b0000000000000000000000a";

let db: FakePrisma;

const lease = (id: string, status: string) =>
  db.asGlobalClient.lease.create({
    data: {
      id,
      companyId: C,
      unitId: UNIT,
      status,
      isDeleted: false,
      rentAmount: 100,
      startDate: new Date("2026-01-01T00:00:00.000Z"),
      endDate: new Date("2026-12-31T00:00:00.000Z"),
    } as never,
  });

beforeEach(() => {
  db = new FakePrisma();
  h.db = db;
});

describe("the two sets partition LeaseStatus (L2)", () => {
  /**
   * The point of the partition test: the running set is not written down anywhere. It is
   * LeaseStatus minus ENDED_LEASE_STATUSES, so a status added to the enum next year is in exactly
   * one of them and cannot be in neither.
   */
  it("every LeaseStatus value is in exactly one of ended and running", () => {
    const all = ["PENDING", "ACTIVE", "EXPIRED", "TERMINATED", "RENEWED", "CANCELLED"];
    for (const s of all) {
      const ended = ENDED_LEASE_STATUSES.has(s);
      const running = RUNNING_LEASE_STATUSES.has(s);
      expect(ended !== running, `${s} is in ${ended && running ? "both" : "neither"}`).toBe(true);
    }
    expect(ENDED_LEASE_STATUSES.size + RUNNING_LEASE_STATUSES.size).toBe(all.length);
  });

  it("RENEWED is running, and is not ended", () => {
    expect(RUNNING_LEASE_STATUSES.has("RENEWED")).toBe(true);
    expect(ENDED_LEASE_STATUSES.has("RENEWED")).toBe(false);
  });

  it("the ended set is exactly TERMINATED, CANCELLED, EXPIRED", () => {
    expect([...ENDED_LEASE_STATUSES].sort()).toEqual(["CANCELLED", "EXPIRED", "TERMINATED"]);
  });

  /**
   * The third set, and the one the double-let guard reads. "Puts a tenant in the unit" is not the
   * same question as "has not ended": a PENDING lease has not started. Whether a PENDING lease
   * should nonetheless block a second lease is NOT RULED - see the set's own declaration and
   * docs/findings/L4-the-double-let-and-what-running-means.md. These cases pin what is true today
   * so that a ruling either way changes a test on purpose rather than by accident.
   */
  it("occupying is a subset of running, and never contains an ended status", () => {
    for (const s of OCCUPYING_LEASE_STATUSES) {
      expect(RUNNING_LEASE_STATUSES.has(s), `${s} occupies but is not running`).toBe(true);
      expect(ENDED_LEASE_STATUSES.has(s), `${s} occupies but has ended`).toBe(false);
    }
  });

  it("occupying is exactly ACTIVE and RENEWED today", () => {
    expect([...OCCUPYING_LEASE_STATUSES].sort()).toEqual(["ACTIVE", "RENEWED"]);
  });

  it("PENDING is running and does not occupy - the one unruled difference", () => {
    expect(RUNNING_LEASE_STATUSES.has("PENDING")).toBe(true);
    expect(OCCUPYING_LEASE_STATUSES.has("PENDING")).toBe(false);
  });
});

describe("countActiveLeasesOnUnit counts every running lease (L4, the double-let)", () => {
  it("counts a RENEWED lease, so a second lease cannot be let onto the unit", async () => {
    await lease("1000000000000000000000a1", "RENEWED");
    const n = await countActiveLeasesOnUnit(UNIT, undefined, db.asGlobalClient as never);
    expect(n, "a RENEWED lease is running: the unit is occupied and a second lease is a double-let").toBe(1);
  });

  it("does NOT count a PENDING lease, which is the behaviour it had and which is unruled", async () => {
    await lease("1000000000000000000000a2", "PENDING");
    expect(
      await countActiveLeasesOnUnit(UNIT, undefined, db.asGlobalClient as never),
      "counting PENDING here reddens 8 reviewed cases in reservation-lease-hold.test.ts; the owner has the question",
    ).toBe(0);
  });

  it("counts an ACTIVE lease, as it always did", async () => {
    await lease("1000000000000000000000a3", "ACTIVE");
    expect(await countActiveLeasesOnUnit(UNIT, undefined, db.asGlobalClient as never)).toBe(1);
  });

  it("counts an ACTIVE and a RENEWED lease on one unit as two", async () => {
    await lease("1000000000000000000000a4", "ACTIVE");
    await lease("1000000000000000000000a5", "RENEWED");
    expect(await countActiveLeasesOnUnit(UNIT, undefined, db.asGlobalClient as never)).toBe(2);
  });

  it.each(["TERMINATED", "CANCELLED", "EXPIRED"])("does not count a %s lease", async (status) => {
    await lease("1000000000000000000000a6", status);
    expect(await countActiveLeasesOnUnit(UNIT, undefined, db.asGlobalClient as never)).toBe(0);
  });

  it("does not count a soft-deleted running lease", async () => {
    await db.asGlobalClient.lease.create({
      data: {
        id: "1000000000000000000000a7", companyId: C, unitId: UNIT, status: "RENEWED",
        isDeleted: true, rentAmount: 100,
        startDate: new Date("2026-01-01T00:00:00.000Z"), endDate: new Date("2026-12-31T00:00:00.000Z"),
      } as never,
    });
    expect(await countActiveLeasesOnUnit(UNIT, undefined, db.asGlobalClient as never)).toBe(0);
  });

  it("still excludes the lease being edited", async () => {
    await lease("1000000000000000000000a8", "RENEWED");
    expect(await countActiveLeasesOnUnit(UNIT, "1000000000000000000000a8", db.asGlobalClient as never)).toBe(0);
  });

  it("counts only the unit asked about", async () => {
    await lease("1000000000000000000000a9", "RENEWED");
    expect(await countActiveLeasesOnUnit("b0000000000000000000000b", undefined, db.asGlobalClient as never)).toBe(0);
  });
});
