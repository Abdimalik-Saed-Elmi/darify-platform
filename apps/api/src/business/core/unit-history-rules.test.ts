import { describe, expect, it } from "vitest";
import {
  foldEvents,
  mismatches,
  neededTypes,
  planSourceEvents,
  viewFromFold,
  viewFromRows,
  type FoldableEvent,
  type LeaseState,
  type OwnershipState,
  type SourceKind,
} from "./unit-history-rules";

const NOW = "2025-03-18T09:00:00.000Z";
const own = (over: Partial<OwnershipState> = {}): OwnershipState => ({
  ownerUserId: "u1",
  startDate: "2024-01-01T00:00:00.000Z",
  endDate: null,
  isActive: true,
  ...over,
});
const lease = (over: Partial<LeaseState> = {}): LeaseState => ({
  tenantIds: ["t1"],
  startDate: "2024-02-01T00:00:00.000Z",
  endDate: "2025-01-31T00:00:00.000Z",
  terminatedAt: null,
  ...over,
});

/** Plays writes through planSourceEvents the way recordSourceStates does, for one source. */
function play(kind: SourceKind, ref: string, states: Array<{ state: OwnershipState | LeaseState | null; deleted?: boolean }>): FoldableEvent[] {
  const events: FoldableEvent[] = [];
  for (const { state, deleted } of states) {
    const folded = foldEvents(events).get(`${kind}:${ref}`)?.state ?? null;
    const had = events.length > 0;
    const current = deleted ? (had ? null : state) : state;
    for (const d of planSourceEvents({ kind, hadEvents: had, folded, current, rowDeleted: !!deleted, now: NOW })) {
      events.push({ sourceKind: kind, sourceRef: ref, sourceDeleted: d.sourceDeleted, facts: d.facts });
    }
  }
  return events;
}

describe("backfill: the minimum set (ADR-032)", () => {
  it("an active Ownership is one OWNERSHIP_BEGAN", () => {
    expect(play("OWNERSHIP", "o1", [{ state: own() }]).map((e) => e.facts.type)).toEqual(["OWNERSHIP_BEGAN"]);
  });
  it("an ended Ownership is OWNERSHIP_BEGAN (open) then OWNERSHIP_ENDED", () => {
    const ev = play("OWNERSHIP", "o1", [{ state: own({ isActive: false, endDate: "2025-02-01T00:00:00.000Z" }) }]);
    expect(ev.map((e) => e.facts.type)).toEqual(["OWNERSHIP_BEGAN", "OWNERSHIP_ENDED"]);
    expect(ev[0].facts).toMatchObject({ state: { isActive: true, endDate: null } });
  });
  it("a Lease is one LEASED; a terminated one adds LEASE_TERMINATED", () => {
    expect(play("LEASE", "l1", [{ state: lease() }]).map((e) => e.facts.type)).toEqual(["LEASED"]);
    expect(
      play("LEASE", "l1", [{ state: lease({ terminatedAt: "2024-10-01T00:00:00.000Z", endDate: "2024-10-05T00:00:00.000Z" }) }]).map((e) => e.facts.type),
    ).toEqual(["LEASED", "LEASE_TERMINATED"]);
  });
  it("a soft-deleted row gets its events with the deleted flag and stays off the view (ADR-030)", () => {
    const ev = play("OWNERSHIP", "o1", [{ state: own(), deleted: true }]);
    expect(ev).toEqual([expect.objectContaining({ sourceDeleted: true })]);
    expect(viewFromFold(foldEvents(ev)).ownerships).toEqual([]);
  });
  it("never writes a CORRECTION on first sight", () => {
    for (const s of [own(), own({ isActive: false }), lease({ terminatedAt: NOW })]) {
      const kind: SourceKind = "ownerUserId" in s ? "OWNERSHIP" : "LEASE";
      expect(play(kind, "x", [{ state: s }]).some((e) => e.facts.type === "CORRECTION")).toBe(false);
    }
  });
});

describe("live writers", () => {
  it("a change of Owner ends the old Ownership with OWNERSHIP_ENDED", () => {
    const ev = play("OWNERSHIP", "o1", [{ state: own() }, { state: own({ isActive: false, endDate: "2025-02-01T00:00:00.000Z" }) }]);
    expect(ev.map((e) => e.facts.type)).toEqual(["OWNERSHIP_BEGAN", "OWNERSHIP_ENDED"]);
  });
  it("a termination is LEASE_TERMINATED and carries the move-out end date", () => {
    const ev = play("LEASE", "l1", [{ state: lease() }, { state: lease({ terminatedAt: NOW, endDate: "2025-03-20T00:00:00.000Z" }) }]);
    expect(ev.map((e) => e.facts.type)).toEqual(["LEASED", "LEASE_TERMINATED"]);
    expect(viewFromFold(foldEvents(ev)).leases[0]).toMatchObject({ terminatedAt: NOW, endDate: "2025-03-20T00:00:00.000Z" });
  });
  it("any other change is a CORRECTION; a soft delete is a CORRECTION that withdraws the period; a restore brings it back", () => {
    const ev = play("OWNERSHIP", "o1", [
      { state: own() },
      { state: own({ startDate: "2023-12-01T00:00:00.000Z" }) },
      { state: own(), deleted: true },
      { state: own() },
    ]);
    expect(ev.map((e) => e.facts.type)).toEqual(["OWNERSHIP_BEGAN", "CORRECTION", "CORRECTION", "CORRECTION"]);
    expect(viewFromFold(foldEvents(ev.slice(0, 3))).ownerships).toEqual([]);
    expect(viewFromFold(foldEvents(ev)).ownerships).toEqual([{ ownershipId: "o1", ...own() }]);
  });
  it("writes nothing when nothing in the period changed", () => {
    const ev = play("LEASE", "l1", [{ state: lease() }, { state: lease() }]);
    expect(ev).toHaveLength(1);
  });
});

describe("the rebuilt view and the necessity of each type", () => {
  const rowsOwn = [
    { id: "o1", ownerId: "u1", startDate: new Date("2024-01-01"), endDate: new Date("2025-02-01"), isActive: false, isDeleted: false },
    { id: "o2", ownerId: "u2", startDate: new Date("2025-02-01"), endDate: null, isActive: true, isDeleted: false },
    { id: "o3", ownerId: "u3", startDate: new Date("2023-01-01"), endDate: null, isActive: true, isDeleted: true },
  ];
  const rowsLease = [
    { id: "l1", tenantIds: ["t2", "t1"], startDate: new Date("2024-02-01"), endDate: new Date("2024-10-05"), terminatedAt: new Date("2024-10-01"), isDeleted: false },
  ];
  const events: FoldableEvent[] = [
    ...play("OWNERSHIP", "o1", [{ state: own({ isActive: false, endDate: "2025-02-01T00:00:00.000Z" }) }]),
    ...play("OWNERSHIP", "o2", [{ state: own({ ownerUserId: "u2", startDate: "2025-02-01T00:00:00.000Z" }) }]),
    ...play("OWNERSHIP", "o3", [{ state: own({ ownerUserId: "u3", startDate: "2023-01-01T00:00:00.000Z" }), deleted: true }]),
    ...play("LEASE", "l1", [{ state: lease({ tenantIds: ["t1", "t2"], terminatedAt: "2024-10-01T00:00:00.000Z", endDate: "2024-10-05T00:00:00.000Z" }) }]),
  ];
  const unit = { unitId: "unit1", rows: viewFromRows(rowsOwn, rowsLease), events };

  it("rebuilds exactly the rows' view", () => {
    expect(viewFromFold(foldEvents(events))).toEqual(unit.rows);
    expect(mismatches([unit])).toEqual([]);
  });
  it("needs every type it wrote: without any one of them the view breaks", () => {
    expect(neededTypes([unit])).toEqual({
      OWNERSHIP_BEGAN: { written: 3, neededBy: 1 },
      OWNERSHIP_ENDED: { written: 1, neededBy: 1 },
      LEASED: { written: 1, neededBy: 1 },
      LEASE_TERMINATED: { written: 1, neededBy: 1 },
    });
  });
});

describe("LEASE_RENEWED (round 4 Q4-12): a renewal or extension is not a Correction", () => {
  const renewedEnd = "2026-01-31T00:00:00.000Z";
  it("moving a running lease's contract end later is LEASE_RENEWED, dated when it is recorded", () => {
    const ev = play("LEASE", "l1", [{ state: lease() }, { state: lease({ endDate: renewedEnd }) }]);
    expect(ev.map((e) => e.facts.type)).toEqual(["LEASED", "LEASE_RENEWED"]);
    expect(ev[1].facts).toEqual({ type: "LEASE_RENEWED", endDate: renewedEnd });
    expect(viewFromFold(foldEvents(ev)).leases[0]).toMatchObject({ endDate: renewedEnd, terminatedAt: null });
  });
  it("making a running lease open-ended is an extension: LEASE_RENEWED with no end", () => {
    const ev = play("LEASE", "l1", [{ state: lease() }, { state: lease({ endDate: null }) }]);
    expect(ev.map((e) => e.facts.type)).toEqual(["LEASED", "LEASE_RENEWED"]);
    expect(viewFromFold(foldEvents(ev)).leases[0].endDate).toBeNull();
  });
  it("renewing twice, then terminating, keeps each happening as its own event", () => {
    const ev = play("LEASE", "l1", [
      { state: lease() },
      { state: lease({ endDate: renewedEnd }) },
      { state: lease({ endDate: "2027-01-31T00:00:00.000Z" }) },
      { state: lease({ endDate: "2026-06-05T00:00:00.000Z", terminatedAt: "2026-06-01T00:00:00.000Z" }) },
    ]);
    expect(ev.map((e) => e.facts.type)).toEqual(["LEASED", "LEASE_RENEWED", "LEASE_RENEWED", "LEASE_TERMINATED"]);
  });
  it("shortening the end, setting an end on an open-ended lease, or changing anything else with it stays a CORRECTION", () => {
    const shorter = play("LEASE", "l1", [{ state: lease() }, { state: lease({ endDate: "2024-12-31T00:00:00.000Z" }) }]);
    const endSet = play("LEASE", "l1", [{ state: lease({ endDate: null }) }, { state: lease() }]);
    const withTenants = play("LEASE", "l1", [{ state: lease() }, { state: lease({ endDate: renewedEnd, tenantIds: ["t1", "t9"] }) }]);
    for (const ev of [shorter, endSet, withTenants]) expect(ev.map((e) => e.facts.type)).toEqual(["LEASED", "CORRECTION"]);
  });
  it("the backfill never writes one: first sight of a renewed lease is a single LEASED", () => {
    expect(play("LEASE", "l1", [{ state: lease({ endDate: renewedEnd }) }]).map((e) => e.facts.type)).toEqual(["LEASED"]);
  });
  it("is needed when written: rebuilding a renewed lease without LEASE_RENEWED breaks the match", () => {
    const events = play("LEASE", "l1", [{ state: lease() }, { state: lease({ endDate: renewedEnd }) }]);
    const rows = viewFromRows([], [{ id: "l1", tenantIds: ["t1"], startDate: new Date("2024-02-01"), endDate: new Date(renewedEnd), terminatedAt: null, isDeleted: false }]);
    const unit = { unitId: "unit2", rows, events };
    expect(mismatches([unit])).toEqual([]);
    expect(neededTypes([unit])).toEqual({ LEASED: { written: 1, neededBy: 1 }, LEASE_RENEWED: { written: 1, neededBy: 1 } });
  });
});

describe("#159: facts read back from PostgreSQL's jsonb (keys re-ordered) are the same facts", () => {
  /** What jsonb hands back: the same object with its keys re-ordered (shorter keys first). */
  const asJsonb = <T extends object>(o: T): T =>
    Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0))) as T;

  it("an unchanged period writes nothing", () => {
    expect(planSourceEvents({ kind: "LEASE", hadEvents: true, folded: asJsonb(lease()), current: lease(), now: NOW })).toEqual([]);
    expect(planSourceEvents({ kind: "OWNERSHIP", hadEvents: true, folded: asJsonb(own()), current: own(), now: NOW })).toEqual([]);
  });

  it("an ended ownership is OWNERSHIP_ENDED, not a CORRECTION", () => {
    const ended = own({ endDate: "2025-03-01T00:00:00.000Z", isActive: false });
    const drafts = planSourceEvents({ kind: "OWNERSHIP", hadEvents: true, folded: asJsonb(own()), current: ended, now: NOW });
    expect(drafts.map((d) => d.facts.type)).toEqual(["OWNERSHIP_ENDED"]);
  });

  it("a terminated lease is LEASE_TERMINATED, and an extension LEASE_RENEWED, not CORRECTIONs", () => {
    const terminated = lease({ terminatedAt: "2025-03-17T00:00:00.000Z", endDate: "2025-03-17T00:00:00.000Z" });
    expect(planSourceEvents({ kind: "LEASE", hadEvents: true, folded: asJsonb(lease()), current: terminated, now: NOW }).map((d) => d.facts.type)).toEqual(["LEASE_TERMINATED"]);
    const extended = lease({ endDate: "2026-01-31T00:00:00.000Z" });
    expect(planSourceEvents({ kind: "LEASE", hadEvents: true, folded: asJsonb(lease()), current: extended, now: NOW }).map((d) => d.facts.type)).toEqual(["LEASE_RENEWED"]);
  });

  it("a real change is still a CORRECTION, and array order still counts", () => {
    const moved = lease({ startDate: "2024-03-01T00:00:00.000Z" });
    expect(planSourceEvents({ kind: "LEASE", hadEvents: true, folded: asJsonb(lease()), current: moved, now: NOW }).map((d) => d.facts.type)).toEqual(["CORRECTION"]);
    const two = lease({ tenantIds: ["t1", "t2"] });
    expect(planSourceEvents({ kind: "LEASE", hadEvents: true, folded: lease({ tenantIds: ["t2", "t1"] }), current: two, now: NOW }).map((d) => d.facts.type)).toEqual(["CORRECTION"]);
  });
});

describe("#159 / #195 review: the rebuilt view's checks (mismatches, neededTypes) on facts read back from jsonb", () => {
  /** jsonb's key order at every level: shorter keys first, then bytewise. Arrays keep their order. */
  const jsonbDeep = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(jsonbDeep);
    if (v && typeof v === "object") {
      return Object.fromEntries(
        Object.keys(v as object)
          .sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0))
          .map((k) => [k, jsonbDeep((v as Record<string, unknown>)[k])]),
      );
    }
    return v;
  };
  const rowsOwn = [
    { id: "o1", ownerId: "u1", startDate: new Date("2024-01-01"), endDate: new Date("2025-02-01"), isActive: false, isDeleted: false },
    { id: "o2", ownerId: "u2", startDate: new Date("2025-02-01"), endDate: null, isActive: true, isDeleted: false },
  ];
  const rowsLease = [
    { id: "l1", tenantIds: ["t2", "t1"], startDate: new Date("2024-02-01"), endDate: new Date("2024-10-05"), terminatedAt: new Date("2024-10-01"), isDeleted: false },
  ];
  const written: FoldableEvent[] = [
    ...play("OWNERSHIP", "o1", [{ state: own() }, { state: own({ isActive: false, endDate: "2025-02-01T00:00:00.000Z" }) }]),
    ...play("OWNERSHIP", "o2", [{ state: own({ ownerUserId: "u2", startDate: "2025-02-01T00:00:00.000Z" }) }]),
    ...play("LEASE", "l1", [{ state: lease({ tenantIds: ["t1", "t2"] }) }, { state: lease({ tenantIds: ["t1", "t2"], terminatedAt: "2024-10-01T00:00:00.000Z", endDate: "2024-10-05T00:00:00.000Z" }) }]),
  ];
  const readBack = written.map((e) => ({ ...e, facts: jsonbDeep(e.facts) as FoldableEvent["facts"] }));
  const rows = viewFromRows(rowsOwn, rowsLease);

  it("the re-ordering is real: the facts' keys come back in another order", () => {
    expect(JSON.stringify(readBack.map((e) => e.facts))).not.toBe(JSON.stringify(written.map((e) => e.facts)));
  });

  it("no Unit is reported as mismatched, and every type keeps the same necessity", () => {
    expect(mismatches([{ unitId: "unit1", rows, events: written }])).toEqual([]);
    expect(mismatches([{ unitId: "unit1", rows, events: readBack }])).toEqual([]);
    expect(neededTypes([{ unitId: "unit1", rows, events: readBack }])).toEqual(neededTypes([{ unitId: "unit1", rows, events: written }]));
  });

  it("a real difference is still a mismatch after the read-back", () => {
    const moved = viewFromRows([{ ...rowsOwn[0], startDate: new Date("2024-01-02") }, rowsOwn[1]], rowsLease);
    expect(mismatches([{ unitId: "unit1", rows: moved, events: readBack }])).toEqual(["unit1"]);
  });
});
