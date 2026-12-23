import type { Prisma, UnitEventOrigin, UnitEventType } from "@prisma/client";
import {
  foldEvents,
  ownershipState,
  planSourceEvents,
  type EventFacts,
  type FoldableEvent,
  type LeaseState,
  type OwnershipState,
  type SourceKind,
  rolesFromEvents,
  viewFromFold,
} from "@/business/core/unit-history-rules";
import { BUILDING_ROLE_KINDS, type BuildingRoleKind } from "@/business/core/building-roles";
import { UNIT_ROLE_KINDS, type UnitRoleKind } from "@/business/core/unit-roles";

/**
 * Core Unit History service (Phase 0 step 7; ADR-012, ADR-032, ADR-044). Every Unit Event is written
 * here. Events are appended, never edited or deleted.
 *
 * Writers do not compose events by hand. After a write, they hand this service the current state
 * of the periods on a Unit (`recordSourceStates`); the service folds the Unit's events, compares,
 * and appends exactly the events that bring the history up to date (unit-history-rules.ts). The
 * backfill is the same call made once per Unit, so backfilled and live history follow one rule.
 *
 * An event never references a module table: the record it is about is held as an opaque kind and
 * reference (sourceKind, sourceRef), and `summary` is a self-contained snapshot in business words.
 * Core: imports nothing from a module.
 */

type Db = Prisma.TransactionClient;

export type SourceRow = {
  ref: string;
  /** Current state of the period on this Unit. */
  state: OwnershipState | LeaseState;
  isDeleted: boolean;
  /** Persons involved (the Owner's Person; the Tenants' Persons). */
  personIds: string[];
  /** Names for the snapshot, as they are now. */
  names: string[];
};

const ORDER: Prisma.UnitEventOrderByWithRelationInput[] = [{ createdAt: "asc" }, { id: "asc" }];

function describe(kind: SourceKind, facts: EventFacts, names: string[]): string {
  const who = names.filter(Boolean).join(", ") || "unknown";
  const day = (d: string | null | undefined) => (d ? d.slice(0, 10) : "an unrecorded date");
  switch (facts.type) {
    case "OWNERSHIP_BEGAN":
      return `Ownership began: ${who}, from ${day(facts.state.startDate)}`;
    case "OWNERSHIP_ENDED":
      return `Ownership ended: ${who}, on ${day(facts.endDate)}`;
    case "LEASED":
      return `Leased to ${who}, from ${day(facts.state.startDate)}${facts.state.endDate ? ` to ${day(facts.state.endDate)}` : ""}`;
    case "LEASE_TERMINATED":
      return `Lease terminated: ${who}, on ${day(facts.terminatedAt)}`;
    case "LEASE_RENEWED":
      return `Lease renewed: ${who}, ${facts.endDate ? `to ${day(facts.endDate)}` : "with no end date"}`;
    case "CORRECTION":
      return facts.state
        ? `Correction to the ${kind === "OWNERSHIP" ? "ownership" : "lease"} of ${who}`
        : `Correction: the ${kind === "OWNERSHIP" ? "ownership" : "lease"} of ${who} is withdrawn`;
  }
}

export async function loadUnitEvents(db: Db, unitId: string, sourceKind?: SourceKind) {
  return db.unitEvent.findMany({ where: { unitId, ...(sourceKind ? { sourceKind } : {}) }, orderBy: ORDER });
}

export function toFoldable(rows: Array<{ sourceKind: string; sourceRef: string; sourceDeleted: boolean; summary: Prisma.JsonValue }>): FoldableEvent[] {
  return rows.map((r) => ({
    sourceKind: r.sourceKind as SourceKind,
    sourceRef: r.sourceRef,
    sourceDeleted: r.sourceDeleted,
    facts: (r.summary as { facts: EventFacts }).facts,
  }));
}

/**
 * Brings the history of one kind of period on one Unit up to date with `rows` (every row of that
 * kind currently on the Unit, soft-deleted ones included). Periods the events show on this Unit but
 * that are no longer among `rows` (a lease moved to another Unit) are withdrawn by a CORRECTION.
 * Returns the number of events appended.
 */
export async function recordSourceStates(
  db: Db,
  args: {
    companyId: string;
    unitId: string;
    module: "core" | "pm" | "assoc" | "sales";
    sourceKind: SourceKind;
    rows: SourceRow[];
    /** ADR-044: the Person who authorised the change, when known. Null in the backfill. */
    authorisedByPersonId?: string | null;
    /** The business date a CORRECTION is dated on (the frozen "now" in the harness). */
    now?: Date;
    /** BACKFILL only from the step 7 backfill; application code leaves it unset (RECORDED). */
    origin?: UnitEventOrigin;
    /** Brief 8 I: stored as summary.context on each event appended (a handover's grouping). */
    context?: Record<string, unknown>;
  },
): Promise<number> {
  const existing = await loadUnitEvents(db, args.unitId, args.sourceKind);
  const folded = foldEvents(toFoldable(existing));
  const hadEvents = new Set(existing.map((e) => e.sourceRef));
  const lastNames = new Map<string, { personIds: string[]; names: string[] }>();
  for (const e of existing) {
    const s = e.summary as { names?: string[] };
    lastNames.set(e.sourceRef, { personIds: e.personIds, names: s.names ?? [] });
  }
  const now = (args.now ?? new Date()).toISOString();
  let appended = 0;

  const append = async (ref: string, personIds: string[], names: string[], drafts: ReturnType<typeof planSourceEvents>) => {
    for (const d of drafts) {
      await db.unitEvent.create({
        data: {
          companyId: args.companyId,
          unitId: args.unitId,
          type: d.facts.type,
          origin: args.origin ?? "RECORDED",
          occurredOn: new Date(d.occurredOn),
          module: args.module,
          sourceKind: args.sourceKind,
          sourceRef: ref,
          sourceDeleted: d.sourceDeleted,
          personIds,
          ...(args.authorisedByPersonId ? { authorisedByPersonId: args.authorisedByPersonId } : {}),
          summary: {
            text: describe(args.sourceKind, d.facts, names),
            names,
            facts: d.facts,
            ...(d.dateUnknown ? { dateUnknown: true } : {}),
            ...(args.context ? { context: args.context } : {}),
          } as Prisma.InputJsonValue,
        },
        select: { id: true },
      });
      appended++;
    }
  };

  const seen = new Set<string>();
  for (const row of args.rows) {
    seen.add(row.ref);
    const key = `${args.sourceKind}:${row.ref}`;
    const had = hadEvents.has(row.ref);
    const current = row.isDeleted ? (had ? null : row.state) : row.state;
    const drafts = planSourceEvents({
      kind: args.sourceKind,
      hadEvents: had,
      folded: folded.get(key)?.state ?? null,
      current,
      rowDeleted: row.isDeleted,
      now,
    });
    await append(row.ref, row.personIds, row.names, drafts);
  }
  for (const [key, v] of folded) {
    const ref = key.slice(key.indexOf(":") + 1);
    if (seen.has(ref) || !v.state) continue;
    const last = lastNames.get(ref) ?? { personIds: [], names: [] };
    await append(ref, last.personIds, last.names, [{ facts: { type: "CORRECTION", state: null }, occurredOn: now, sourceDeleted: false }]);
  }
  return appended;
}

/** The Ownership half: core reads its own Ownerships, the owners' names (platform) and Persons (core). */
export async function syncOwnershipHistory(
  db: Db,
  unitId: string,
  opts: { authorisedByPersonId?: string | null; now?: Date; origin?: UnitEventOrigin; context?: Record<string, unknown> } = {},
): Promise<number> {
  const rows = await db.ownership.findMany({
    where: { unitId },
    select: { id: true, companyId: true, ownerId: true, personId: true, startDate: true, endDate: true, isActive: true, isDeleted: true },
    orderBy: { id: "asc" },
  });
  if (!rows.length) {
    const any = await db.unitEvent.count({ where: { unitId, sourceKind: "OWNERSHIP" } });
    if (!any) return 0;
  }
  const unit = await db.unit.findUnique({ where: { id: unitId }, select: { companyId: true } });
  if (!unit) return 0;
  const owners = await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.ownerId))] } }, select: { id: true, name: true } });
  const nameOf = new Map(owners.map((o) => [o.id, o.name]));
  return recordSourceStates(db, {
    companyId: unit.companyId,
    unitId,
    module: "core",
    sourceKind: "OWNERSHIP",
    rows: rows.map((r) => ({
      ref: r.id,
      state: ownershipState(r),
      isDeleted: r.isDeleted,
      personIds: r.personId ? [r.personId] : [],
      names: [nameOf.get(r.ownerId) ?? ""],
    })),
    authorisedByPersonId: opts.authorisedByPersonId ?? null,
    now: opts.now,
    origin: opts.origin,
    context: opts.context,
  });
}

/**
 * Brief 8 F: a Module attached or detached its role on a Unit (unit-roles.ts). Written by the Module's
 * own role service, through this one core writer, in the same transaction as the role row. One event
 * per change, never edited:
 *   ROLE_ATTACHED  on effectiveFrom: the role period began.
 *   ROLE_DETACHED  on effectiveTo:   the role period ended.
 * `module` is the role's Module ("pm", "sales", "assoc"); `sourceKind` is the role kind
 * (PM_RENTAL_UNIT, SALES_INVENTORY_ITEM, ASSOC_UNIT) and `sourceRef` the role row's id, both opaque
 * (ADR-012). Role events name no Person. They are a separate stream from the Ownership and Lease
 * periods: recordSourceStates reads only its own sourceKind, so they never enter that fold.
 *
 * Copied from section F's branch (b8-f, 07:00) so section I writes against F's interface. Section I
 * adds one optional field, `context`, stored as summary.context (the handover's grouping).
 */
export async function recordUnitRoleChange(
  db: Db,
  args: {
    companyId: string;
    unitId: string;
    kind: UnitRoleKind;
    roleId: string;
    change: "ATTACHED" | "DETACHED";
    effectiveFrom: Date;
    effectiveTo: Date | null;
    /** ADR-044: the Person who authorised it, when known. */
    authorisedByPersonId?: string | null;
    /** Brief 8 I: stored as summary.context (a handover's grouping). */
    context?: Record<string, unknown>;
  },
): Promise<{ id: string }> {
  const { label, module } = UNIT_ROLE_KINDS[args.kind];
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const type = args.change === "ATTACHED" ? "ROLE_ATTACHED" : "ROLE_DETACHED";
  const occurredOn = args.change === "ATTACHED" ? args.effectiveFrom : (args.effectiveTo ?? args.effectiveFrom);
  const text = args.change === "ATTACHED" ? `Attached as ${label}, from ${day(args.effectiveFrom)}` : `Detached as ${label}, on ${day(occurredOn)}`;
  return db.unitEvent.create({
    data: {
      companyId: args.companyId,
      unitId: args.unitId,
      type,
      origin: "RECORDED",
      occurredOn,
      module,
      sourceKind: args.kind,
      sourceRef: args.roleId,
      personIds: [],
      ...(args.authorisedByPersonId ? { authorisedByPersonId: args.authorisedByPersonId } : {}),
      summary: {
        text,
        names: [],
        facts: { type, role: args.kind, effectiveFrom: args.effectiveFrom.toISOString(), effectiveTo: args.effectiveTo ? args.effectiveTo.toISOString() : null },
        ...(args.context ? { context: args.context } : {}),
      } as Prisma.InputJsonValue,
    },
    select: { id: true },
  });
}

/**
 * Brief 19 (the owner's ruling of 13 November 2026): "Record who changed it, from what, to what, and
 * the reason — and mark the row as a correction, so a reader can tell a back-dating from an original
 * entry." A Module put right the START of a role period it had recorded wrongly. Written by the
 * Module's own role service, through this one core writer, in the same transaction as the role row.
 *
 * The event is a CORRECTION (ADR-012: "an error is fixed by a later Correction event"), never a second
 * ROLE_ATTACHED: the original entry stays as it was written and this one says it was wrong. It sits
 * in the role's own stream (`sourceKind` the role kind, `sourceRef` the role row's id), so the step 7
 * Ownership/Lease fold never reads it, and `rolesFromEvents` reads its `facts.effectiveFrom` as the
 * period's start. `facts.correction` holds what was changed, from what, to what, why and by whom
 * (the User's id and name as opaque values: ADR-012, no link). `occurredOn` is the day the correction
 * was MADE, as every CORRECTION is dated; the corrected start is in the facts.
 */
export async function recordUnitRoleCorrection(
  db: Db,
  args: {
    companyId: string;
    unitId: string;
    kind: UnitRoleKind;
    roleId: string;
    /** The start as it was recorded before the correction. */
    previousEffectiveFrom: Date;
    /** The period as it stands after the correction. */
    effectiveFrom: Date;
    effectiveTo: Date | null;
    reason: string;
    byUserId?: string | null;
    byUserName?: string | null;
    /** ADR-044: the Person who authorised it, when known. */
    authorisedByPersonId?: string | null;
    /** Stored as summary.context (the building period the correction belongs to). */
    context?: Record<string, unknown>;
    /** The instant the correction is dated on (the frozen "now" in a test). */
    now?: Date;
  },
): Promise<{ id: string }> {
  const { label, module } = UNIT_ROLE_KINDS[args.kind];
  const day = (d: Date) => d.toISOString().slice(0, 10);
  return db.unitEvent.create({
    data: {
      companyId: args.companyId,
      unitId: args.unitId,
      type: "CORRECTION",
      origin: "RECORDED",
      occurredOn: args.now ?? new Date(),
      module,
      sourceKind: args.kind,
      sourceRef: args.roleId,
      personIds: [],
      ...(args.authorisedByPersonId ? { authorisedByPersonId: args.authorisedByPersonId } : {}),
      summary: {
        text: `Correction: attached as ${label} from ${day(args.effectiveFrom)}, not from ${day(args.previousEffectiveFrom)}. Reason: ${args.reason}`,
        names: [],
        facts: {
          type: "CORRECTION",
          role: args.kind,
          effectiveFrom: args.effectiveFrom.toISOString(),
          effectiveTo: args.effectiveTo ? args.effectiveTo.toISOString() : null,
          correction: {
            field: "effectiveFrom",
            from: args.previousEffectiveFrom.toISOString(),
            to: args.effectiveFrom.toISOString(),
            reason: args.reason,
            byUserId: args.byUserId ?? null,
            byUserName: args.byUserName ?? null,
          },
        },
        ...(args.context ? { context: args.context } : {}),
      } as Prisma.InputJsonValue,
    },
    select: { id: true },
  });
}

/**
 * Brief 19, ledger review F2: the START of a BUILDING's period in a business was put right. There is
 * no building event stream (building-roles.ts), so the permanent record of the correction is written
 * on the Units of the period, one event each, in the same transaction as the period row: who, the old
 * start, the new start and the reason, marked as a CORRECTION. It is written whether or not the
 * Unit's own role moved (`unitRoleMoved` says which), so the period's old start is never held by the
 * soft-deletable audit log alone.
 *
 * `sourceKind` is the BUILDING attachment kind and `sourceRef` the period row's id, both opaque. It
 * is not a role kind and the facts carry no `effectiveFrom`, so `rolesFromEvents` never reads it as
 * the start of the Unit's role, and the step 7 Ownership/Lease fold never reads it at all.
 */
export async function recordBuildingPeriodCorrection(
  db: Db,
  args: {
    companyId: string;
    unitId: string;
    kind: BuildingRoleKind;
    attachmentId: string;
    previousEffectiveFrom: Date;
    effectiveFrom: Date;
    reason: string;
    /** Whether this Unit's own role was re-dated with the period (its own CORRECTION says to what). */
    unitRoleMoved: boolean;
    byUserId?: string | null;
    byUserName?: string | null;
    authorisedByPersonId?: string | null;
    now?: Date;
  },
): Promise<{ id: string }> {
  const { label, module } = BUILDING_ROLE_KINDS[args.kind];
  const day = (d: Date) => d.toISOString().slice(0, 10);
  return db.unitEvent.create({
    data: {
      companyId: args.companyId,
      unitId: args.unitId,
      type: "CORRECTION",
      origin: "RECORDED",
      occurredOn: args.now ?? new Date(),
      module,
      sourceKind: args.kind,
      sourceRef: args.attachmentId,
      personIds: [],
      ...(args.authorisedByPersonId ? { authorisedByPersonId: args.authorisedByPersonId } : {}),
      summary: {
        text:
          `Correction: this building's period in ${label} starts on ${day(args.effectiveFrom)}, not on ${day(args.previousEffectiveFrom)}. ` +
          `${args.unitRoleMoved ? "This unit's own start moved with it." : "This unit's own dates are unchanged."} Reason: ${args.reason}`,
        names: [],
        facts: {
          type: "CORRECTION",
          buildingRole: args.kind,
          correction: {
            of: "BUILDING_PERIOD",
            field: "effectiveFrom",
            from: args.previousEffectiveFrom.toISOString(),
            to: args.effectiveFrom.toISOString(),
            reason: args.reason,
            unitRoleMoved: args.unitRoleMoved,
            byUserId: args.byUserId ?? null,
            byUserName: args.byUserName ?? null,
          },
        },
      } as Prisma.InputJsonValue,
    },
    select: { id: true },
  });
}

/**
 * Brief 8 I: the Unit's whole history across the three lines, in one read. Core reads only core:
 *   - roles:      the Module role periods, folded from the role Unit Events every Module writes on
 *                 attach and detach (pm RentalUnit, assoc AssocUnit, sales SalesInventoryItem);
 *   - ownerships: core Ownership itself (the only writer is core), with Owner's Share and Person;
 *   - leases:     the lease periods, folded from pm's lease Unit Events (step 7's view);
 *   - events:     every Unit Event, oldest first, with the handover each belongs to, if any.
 * No module table is read, so the history reads the same with any Module switched off (ADR-012).
 * ADR-012's per-role visibility (a sales agent sees ownership events only) is not applied: the
 * route is ADMIN-only, as every route under /admin is.
 */
export async function readUnitHistory(db: Db, args: { companyId: string; unitId: string }) {
  const events = await db.unitEvent.findMany({ where: { unitId: args.unitId, companyId: args.companyId }, orderBy: ORDER });
  const view = viewFromFold(foldEvents(toFoldable(events.filter((e) => e.sourceKind === "OWNERSHIP" || e.sourceKind === "LEASE"))));
  const owns = await db.ownership.findMany({
    where: { unitId: args.unitId, companyId: args.companyId, isDeleted: false },
    select: { id: true, personId: true, ownerId: true, ownerShare: true, startDate: true, endDate: true, isActive: true },
    orderBy: [{ startDate: "asc" }, { id: "asc" }],
  });
  const personIds = [...new Set(owns.map((o) => o.personId).filter((p): p is string => !!p))];
  const persons = personIds.length ? await db.person.findMany({ where: { id: { in: personIds } }, select: { id: true, name: true } }) : [];
  const nameOf = new Map(persons.map((p) => [p.id, p.name]));
  type Summary = { text?: string; context?: { handover?: { saleRef: string; from: string; to: string; transferDate: string } } };
  return {
    unitId: args.unitId,
    roles: rolesFromEvents(events.map((e) => ({ type: e.type, sourceKind: e.sourceKind, sourceRef: e.sourceRef, summary: e.summary }))),
    ownerships: owns.map((o) => ({
      ownershipId: o.id,
      personId: o.personId,
      ownerId: o.ownerId,
      name: (o.personId && nameOf.get(o.personId)) ?? null,
      ownerShare: o.ownerShare ?? 10_000,
      startDate: o.startDate.toISOString(),
      endDate: o.endDate ? o.endDate.toISOString() : null,
      isActive: o.isActive,
    })),
    leases: view.leases,
    events: events.map((e) => {
      const s = e.summary as Summary;
      return {
        id: e.id,
        occurredOn: e.occurredOn.toISOString(),
        type: e.type,
        module: e.module,
        sourceKind: e.sourceKind,
        sourceRef: e.sourceRef,
        text: s.text ?? "",
        handover: s.context?.handover ?? null,
      };
    }),
  };
}

/** The event types written by Module code through appendUnitEvent; the period types go through recordSourceStates. */
export type AppendableUnitEventType = Exclude<UnitEventType, "OWNERSHIP_BEGAN" | "OWNERSHIP_ENDED" | "LEASED" | "LEASE_TERMINATED" | "LEASE_RENEWED" | "CORRECTION">;

/**
 * Appends one dated, self-contained Unit Event written by a Module about its own record (Brief 8:
 * sales' title evidence and double-sale holds). Like every event it references no module table:
 * the record is an opaque kind and reference, and the summary is business words (ADR-012).
 * `authorisedByPersonId` records who authorised it when known (ADR-044). Never edited or deleted.
 */
export async function appendUnitEvent(
  db: Db,
  args: {
    companyId: string;
    unitId: string;
    type: AppendableUnitEventType;
    module: string;
    occurredOn: Date;
    sourceKind: string;
    sourceRef: string;
    personIds: string[];
    authorisedByPersonId?: string | null;
    text: string;
    facts: Record<string, unknown>;
  },
): Promise<string> {
  const row = await db.unitEvent.create({
    data: {
      companyId: args.companyId,
      unitId: args.unitId,
      type: args.type,
      origin: "RECORDED",
      occurredOn: args.occurredOn,
      module: args.module,
      sourceKind: args.sourceKind,
      sourceRef: args.sourceRef,
      personIds: [...new Set(args.personIds)],
      ...(args.authorisedByPersonId ? { authorisedByPersonId: args.authorisedByPersonId } : {}),
      summary: { text: args.text, names: [], facts: { type: args.type, ...args.facts } } as Prisma.InputJsonValue,
    },
    select: { id: true },
  });
  return row.id;
}

/**
 * Brief 8 I (ledger review D1, D2): did this Ownership begin by a unit handover? Its OWNERSHIP_BEGAN
 * event carries summary.context.handover (written by transferOwnership). pm uses this to keep its
 * live-Owner lookups (known-bugs row 9) from moving a seller's money to the buyer, on handed-over
 * Units only, so nothing changes for any Unit whose Owner changed the old way.
 */
export async function ownershipHandover(db: Db, ownershipId: string): Promise<{ saleRef: string; transferDate: string } | null> {
  const e = await db.unitEvent.findFirst({
    where: { sourceKind: "OWNERSHIP", sourceRef: ownershipId, type: "OWNERSHIP_BEGAN" },
    select: { summary: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const h = (e?.summary as { context?: { handover?: { saleRef: string; transferDate: string } } } | undefined)?.context?.handover;
  return h ? { saleRef: h.saleRef, transferDate: h.transferDate } : null;
}
