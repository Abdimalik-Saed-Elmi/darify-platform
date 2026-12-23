/**
 * Pure rules for Unit History (Phase 0 step 7; ADR-012, ADR-032, ADR-044). No Prisma here.
 *
 * WHAT "THE EXISTING UNIT HISTORY SCREEN" IS. No screen or endpoint is titled Unit History today.
 * The history the API already shows per Unit is two lists:
 *   - GET /units/:unitId/ownerships (listOwnershipsForUnit): every non-deleted Ownership of the Unit,
 *     startDate desc, with its owner;
 *   - GET /units/:unitId/leases (listLeasesForUnit): every non-deleted Lease of the Unit, startDate
 *     desc, with its non-deleted Lease Tenants.
 * The HISTORY those lists carry is who held the Unit and over which dates. `UnitHistoryView` below is
 * exactly that projection of them, and the step 7 test rebuilds it from Unit Events and compares:
 *   ownership period: ownership id, owner login id, startDate, endDate, isActive;
 *   lease period:     lease id, the tenant ids, startDate, endDate (contract end), terminatedAt.
 * Left out on purpose, as current state rather than history: lease status (it moves with the clock:
 * auto-expiry), rents, deposits, the Occupancy cache, names (read live from the User/Tenant today).
 *
 * THE MINIMUM EVENT SET (ADR-032). Each event records one dated happening:
 *   OWNERSHIP_BEGAN   on startDate:   the period exists (owner, start, any end already planned).
 *   OWNERSHIP_ENDED   on endDate:     the period stopped (isActive false, endDate).
 *   LEASED            on startDate:   the lease period exists (tenants, start, contract end).
 *   LEASE_TERMINATED  on terminatedAt: the lease was ended early (termination also moves the
 *                     contract end to the move-out date, so the event carries that end too).
 *   LEASE_RENEWED     on the day it is recorded: a lease that is not terminated has its contract end
 *                     moved later, or made open-ended (a renewal or an extension). Only the end moves.
 *   CORRECTION        any other change to a period, or its removal (soft delete) or reappearance.
 * The backfill writes only the first four. LEASE_RENEWED and CORRECTION are written only by
 * application code after the backfill: the backfill sees each row once, as it stands, so it cannot
 * see a renewal. ADR-012: an error is fixed by a later Correction; events are never edited. A renewal
 * is not an error, so it is not a Correction (round 4 Q4-12): recording it as one would make every
 * later reading of the stream count renewals as mistakes. Shortening a contract end, or setting an
 * end on an open-ended lease, is not a renewal and stays a CORRECTION.
 * `neededTypes` (and the step 7 test) proves each type the backfill wrote is needed: rebuilding
 * without it breaks the match.
 */

import { UNIT_ROLE_KINDS } from "@/business/core/unit-roles";

export type OwnershipState = {
  ownerUserId: string;
  startDate: string;
  endDate: string | null;
  isActive: boolean;
};
export type LeaseState = {
  tenantIds: string[];
  startDate: string;
  endDate: string | null;
  terminatedAt: string | null;
};
export type SourceKind = "OWNERSHIP" | "LEASE";
export type EventType = "OWNERSHIP_BEGAN" | "OWNERSHIP_ENDED" | "LEASED" | "LEASE_TERMINATED" | "LEASE_RENEWED" | "CORRECTION";
export const EVENT_TYPES: readonly EventType[] = ["OWNERSHIP_BEGAN", "OWNERSHIP_ENDED", "LEASED", "LEASE_TERMINATED", "LEASE_RENEWED", "CORRECTION"];

/** What an event says about its source period. `state: null` in a CORRECTION removes the period. */
export type EventFacts =
  | { type: "OWNERSHIP_BEGAN"; state: OwnershipState }
  | { type: "OWNERSHIP_ENDED"; endDate: string | null }
  | { type: "LEASED"; state: LeaseState }
  | { type: "LEASE_TERMINATED"; terminatedAt: string; endDate: string | null }
  | { type: "LEASE_RENEWED"; endDate: string | null }
  | { type: "CORRECTION"; state: OwnershipState | LeaseState | null };

export type FoldableEvent = {
  sourceKind: SourceKind;
  sourceRef: string;
  /** ADR-030: the source row was soft-deleted when the backfill read it. */
  sourceDeleted: boolean;
  facts: EventFacts;
};

export type OwnershipPeriod = { ownershipId: string } & OwnershipState;
export type LeasePeriod = { leaseId: string } & LeaseState;
export type UnitHistoryView = { ownerships: OwnershipPeriod[]; leases: LeasePeriod[] };

const iso = (d: Date | string | null | undefined): string | null => (d == null ? null : new Date(d).toISOString());

export function ownershipState(row: { ownerId: string; startDate: Date; endDate: Date | null; isActive: boolean }): OwnershipState {
  return { ownerUserId: row.ownerId, startDate: iso(row.startDate) as string, endDate: iso(row.endDate), isActive: row.isActive };
}
export function leaseState(row: { tenantIds: string[]; startDate: Date; endDate: Date | null; terminatedAt: Date | null }): LeaseState {
  return { tenantIds: [...row.tenantIds].sort(), startDate: iso(row.startDate) as string, endDate: iso(row.endDate), terminatedAt: iso(row.terminatedAt) };
}

/**
 * The same JSON VALUE, whatever the order of each object's keys (#159). An event's facts come back from the
 * database: MongoDB keeps the keys in the order they were written, but PostgreSQL's jsonb stores an object's keys
 * re-ordered (shorter keys first). Comparing JSON.stringify output then saw a change where there was none, so on
 * PostgreSQL every sync of a period wrote a CORRECTION, and an ended ownership or a terminated lease was recorded
 * as a CORRECTION instead of OWNERSHIP_ENDED / LEASE_TERMINATED. Array order still counts.
 */
function canonicalJson(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonicalJson);
  if (v && typeof v === "object" && !(v instanceof Date)) {
    return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, canonicalJson((v as Record<string, unknown>)[k])]));
  }
  return v;
}
function sameJson(a: unknown, b: unknown) {
  return JSON.stringify(canonicalJson(a)) === JSON.stringify(canonicalJson(b));
}

/** Folds the events of ONE Unit into the current state of each source period on it (null = not on the screen). */
export function foldEvents(events: readonly FoldableEvent[], skip: ReadonlySet<EventType> = new Set()): Map<string, { kind: SourceKind; state: OwnershipState | LeaseState | null }> {
  const out = new Map<string, { kind: SourceKind; state: OwnershipState | LeaseState | null }>();
  const deleted = new Set<string>();
  for (const e of events) {
    const key = `${e.sourceKind}:${e.sourceRef}`;
    if (e.sourceDeleted) deleted.add(key);
    if (skip.has(e.facts.type)) continue;
    const cur = out.get(key)?.state ?? null;
    let next: OwnershipState | LeaseState | null = cur;
    switch (e.facts.type) {
      case "OWNERSHIP_BEGAN":
      case "LEASED":
        next = e.facts.state;
        break;
      case "OWNERSHIP_ENDED":
        if (cur) next = { ...(cur as OwnershipState), endDate: e.facts.endDate, isActive: false };
        break;
      case "LEASE_TERMINATED":
        if (cur) next = { ...(cur as LeaseState), terminatedAt: e.facts.terminatedAt, endDate: e.facts.endDate };
        break;
      case "LEASE_RENEWED":
        if (cur) next = { ...(cur as LeaseState), endDate: e.facts.endDate };
        break;
      case "CORRECTION":
        next = e.facts.state;
        deleted.delete(key);
        break;
    }
    out.set(key, { kind: e.sourceKind, state: next });
  }
  for (const key of deleted) {
    const v = out.get(key);
    if (v) v.state = null;
  }
  return out;
}

function byStartDesc<T extends { startDate: string }>(idKey: keyof T) {
  return (a: T, b: T) => (a.startDate === b.startDate ? String(a[idKey]).localeCompare(String(b[idKey])) : a.startDate < b.startDate ? 1 : -1);
}

export function viewFromFold(folded: ReturnType<typeof foldEvents>): UnitHistoryView {
  const ownerships: OwnershipPeriod[] = [];
  const leases: LeasePeriod[] = [];
  for (const [key, { kind, state }] of folded) {
    if (!state) continue;
    const ref = key.slice(key.indexOf(":") + 1);
    if (kind === "OWNERSHIP") ownerships.push({ ownershipId: ref, ...(state as OwnershipState) });
    else leases.push({ leaseId: ref, ...(state as LeaseState) });
  }
  return { ownerships: ownerships.sort(byStartDesc("ownershipId")), leases: leases.sort(byStartDesc("leaseId")) };
}

export function viewFromRows(
  ownerships: Array<{ id: string; ownerId: string; startDate: Date; endDate: Date | null; isActive: boolean; isDeleted: boolean }>,
  leases: Array<{ id: string; tenantIds: string[]; startDate: Date; endDate: Date | null; terminatedAt: Date | null; isDeleted: boolean }>,
): UnitHistoryView {
  return {
    ownerships: ownerships.filter((o) => !o.isDeleted).map((o) => ({ ownershipId: o.id, ...ownershipState(o) })).sort(byStartDesc("ownershipId")),
    leases: leases.filter((l) => !l.isDeleted).map((l) => ({ leaseId: l.id, ...leaseState(l) })).sort(byStartDesc("leaseId")),
  };
}

/** True when the contract end moves later: a later date, or from a date to open-ended (null). */
export function endsLater(before: string | null, after: string | null): boolean {
  if (before === null) return false;
  if (after === null) return true;
  return after > before;
}

export type EventDraft = { facts: EventFacts; occurredOn: string; sourceDeleted: boolean; dateUnknown?: true };

/**
 * The events that bring one source period on one Unit from what its events say (`hadEvents`,
 * `folded`) to what its row says now (`current`; null = the period is not on this Unit's screen).
 * `now` dates a CORRECTION. `rowDeleted` marks a backfilled row that is soft-deleted (ADR-030).
 */
export function planSourceEvents(args: {
  kind: SourceKind;
  hadEvents: boolean;
  folded: OwnershipState | LeaseState | null;
  current: OwnershipState | LeaseState | null;
  rowDeleted?: boolean;
  now: string;
}): EventDraft[] {
  const { kind, hadEvents, folded, current, now } = args;
  if (sameJson(folded, current)) return [];

  // First sight of a period (the backfill, or a new row): its beginning, then its end if it has one.
  if (!hadEvents) {
    const live = current ?? null;
    const deleted = !!args.rowDeleted;
    if (!live) return [];
    if (kind === "OWNERSHIP") {
      const s = live as OwnershipState;
      if (s.isActive) return [{ facts: { type: "OWNERSHIP_BEGAN", state: s }, occurredOn: s.startDate, sourceDeleted: deleted }];
      return [
        { facts: { type: "OWNERSHIP_BEGAN", state: { ...s, endDate: null, isActive: true } }, occurredOn: s.startDate, sourceDeleted: deleted },
        s.endDate
          ? { facts: { type: "OWNERSHIP_ENDED", endDate: s.endDate }, occurredOn: s.endDate, sourceDeleted: deleted }
          : { facts: { type: "OWNERSHIP_ENDED", endDate: null }, occurredOn: s.startDate, sourceDeleted: deleted, dateUnknown: true },
      ];
    }
    const s = live as LeaseState;
    if (!s.terminatedAt) return [{ facts: { type: "LEASED", state: s }, occurredOn: s.startDate, sourceDeleted: deleted }];
    // The contract end before termination is not recorded anywhere; the LEASED event carries the
    // end as it stands, and the termination event repeats it.
    return [
      { facts: { type: "LEASED", state: { ...s, terminatedAt: null } }, occurredOn: s.startDate, sourceDeleted: deleted },
      { facts: { type: "LEASE_TERMINATED", terminatedAt: s.terminatedAt, endDate: s.endDate }, occurredOn: s.terminatedAt, sourceDeleted: deleted },
    ];
  }

  // A period that ends: only the end moved.
  if (kind === "OWNERSHIP" && folded && current) {
    const f = folded as OwnershipState;
    const c = current as OwnershipState;
    if (f.isActive && !c.isActive && sameJson({ ...f, endDate: c.endDate, isActive: false }, c)) {
      return [{ facts: { type: "OWNERSHIP_ENDED", endDate: c.endDate }, occurredOn: c.endDate ?? now, sourceDeleted: false }];
    }
  }
  if (kind === "LEASE" && folded && current) {
    const f = folded as LeaseState;
    const c = current as LeaseState;
    if (f.terminatedAt === null && c.terminatedAt !== null && sameJson({ ...f, terminatedAt: c.terminatedAt, endDate: c.endDate }, c)) {
      return [{ facts: { type: "LEASE_TERMINATED", terminatedAt: c.terminatedAt, endDate: c.endDate }, occurredOn: c.terminatedAt, sourceDeleted: false }];
    }
    // A renewal or an extension: a running lease whose contract end moves later or becomes open-ended.
    if (f.terminatedAt === null && c.terminatedAt === null && sameJson({ ...f, endDate: c.endDate }, c) && endsLater(f.endDate, c.endDate)) {
      return [{ facts: { type: "LEASE_RENEWED", endDate: c.endDate }, occurredOn: now, sourceDeleted: false }];
    }
  }
  return [{ facts: { type: "CORRECTION", state: current }, occurredOn: now, sourceDeleted: false }];
}

/** Units whose rebuilt view differs from the rows' view. */
export function mismatches(
  units: Array<{ unitId: string; rows: UnitHistoryView; events: FoldableEvent[] }>,
  skip: ReadonlySet<EventType> = new Set(),
): string[] {
  return units.filter((u) => !sameJson(viewFromFold(foldEvents(u.events, skip)), u.rows)).map((u) => u.unitId);
}

/** For each event type present in the events: is it needed (does rebuilding without it break the match)? */
export function neededTypes(units: Array<{ unitId: string; rows: UnitHistoryView; events: FoldableEvent[] }>): Record<string, { written: number; neededBy: number }> {
  const out: Record<string, { written: number; neededBy: number }> = {};
  for (const t of EVENT_TYPES) {
    const written = units.reduce((n, u) => n + u.events.filter((e) => e.facts.type === t).length, 0);
    if (!written) continue;
    out[t] = { written, neededBy: mismatches(units, new Set([t])).length };
  }
  return out;
}

/**
 * Brief 8 I: Module role periods on a Unit, from the role Unit Events (ROLE_ATTACHED, ROLE_DETACHED)
 * that each Module writes through recordUnitRoleChange (section F's writer). Each event carries the
 * period as it stood (facts: { role, effectiveFrom, effectiveTo }), so a period is its latest event.
 * The step 7 Ownership/Lease fold above is not involved: role events are their own stream.
 *
 * Brief 19: a CORRECTION on a role kind (recordUnitRoleCorrection: a start typed wrongly and put
 * right) moves the period's start to the corrected date and leaves its end as it stood. The shape
 * answered is the same.
 */
export type RolePeriodView = { roleKind: string; module: string; ref: string; effectiveFrom: string; effectiveTo: string | null };

export function rolesFromEvents(events: ReadonlyArray<{ type: string; sourceKind: string; sourceRef: string; summary: unknown }>): RolePeriodView[] {
  const byRef = new Map<string, RolePeriodView>();
  for (const e of events) {
    const isRoleCorrection = e.type === "CORRECTION" && e.sourceKind in UNIT_ROLE_KINDS;
    if (e.type !== "ROLE_ATTACHED" && e.type !== "ROLE_DETACHED" && !isRoleCorrection) continue;
    const f = (e.summary as { facts?: { effectiveFrom?: string; effectiveTo?: string | null } }).facts ?? {};
    if (!f.effectiveFrom) continue;
    if (isRoleCorrection) {
      // The corrected start; the end is whatever the period's own events have said so far.
      const key = `${e.sourceKind}:${e.sourceRef}`;
      const current = byRef.get(key);
      byRef.set(key, {
        roleKind: e.sourceKind,
        module: (UNIT_ROLE_KINDS as Record<string, { module: string }>)[e.sourceKind]?.module ?? "unknown",
        ref: e.sourceRef,
        effectiveFrom: f.effectiveFrom,
        effectiveTo: current ? current.effectiveTo : (f.effectiveTo ?? null),
      });
      continue;
    }
    byRef.set(`${e.sourceKind}:${e.sourceRef}`, {
      roleKind: e.sourceKind,
      module: (UNIT_ROLE_KINDS as Record<string, { module: string }>)[e.sourceKind]?.module ?? "unknown",
      ref: e.sourceRef,
      effectiveFrom: f.effectiveFrom,
      effectiveTo: e.type === "ROLE_DETACHED" ? (f.effectiveTo ?? null) : null,
    });
  }
  return [...byRef.values()].sort((a, b) => (a.effectiveFrom === b.effectiveFrom ? a.ref.localeCompare(b.ref) : a.effectiveFrom < b.effectiveFrom ? -1 : 1));
}
