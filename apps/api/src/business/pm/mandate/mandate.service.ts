import type { Prisma } from "@prisma/client";
import { registerOwnershipObserver } from "@/business/core/ownership-observers";
import { ConflictError } from "@/utils/errors";
import { DEFAULT_PERIOD_APPORTIONMENT, ownersForPeriod, type OwnershipPeriod, type PeriodApportionmentMode, type PeriodOwnersResult } from "@/business/core/ownership-period";
import { planMandates, unitFirstDate, type SyncOrigin } from "./mandate-rules";

/**
 * pm Management Mandate service (Phase 0 step 8; ADR-007, ADR-023, ADR-025, ADR-040 H6, ADR-046).
 * Every Mandate row, and every UnitFeeSettings row's Mandate link, is written here.
 *
 * HOW A MANDATE COMES TO EXIST. Core's Ownership service publishes every Ownership write
 * (src/business/core/ownership-observers.ts); this module registers for it when it is imported, so a
 * change of Owner closes the Unit's Mandate and opens the next in the same transaction (ADR-025).
 * The step 8 backfill makes the same call per Unit with origin BACKFILL, so backfilled and live
 * Mandates follow one rule (mandate-rules.ts).
 *
 * THE FEE TERMS (UnitFeeSettings) hang under the Mandate (plan step 8). The row a Unit shows and
 * charges today keeps its identity and follows the Unit's open Mandate; a Mandate that closes keeps
 * the live terms as they stood frozen on itself (`closedFeeTerms`; ADR-025 "copying the fees across",
 * read from the closed side), and a soft-deleted row stays where it is as history and charges nothing
 * (ADR-040 H6). The Mandate link is written with the row's own `updatedAt`, so re-pointing a row is
 * not an edit of the fee terms (ADR-018: the fee-settings response is frozen). The closed terms are a
 * field, not a copied row, so a change of Owner inserts no UnitFeeSettings document: the golden
 * master's id sequence (and the gateway references that embed it) is untouched.
 *
 * BEHAVIOUR RULE (Brief 11 contract amendment 1, known-bugs row 9): the fee a Payment takes comes from
 * the Mandate active at payment time (`feeSettingsForUnit`), which is the Unit's active Ownership's
 * Mandate, exactly as the live Unit fee row was read before. M6 and M10 are reproduced, not fixed.
 *
 * PERIOD APPORTIONMENT (ADR-046). `rentPeriodOwners` applies the Mandate's setting through core's
 * `ownersForPeriod`: WHOLE_PERIOD is today's rule (the Owner holding the period's first day) and
 * PRO_RATA splits by days held. Nothing in Phase 0 sets PRO_RATA, and no money is posted by this
 * function yet (Phase 1's M6 fix will). Associations never read a Mandate's setting (round 7 R7-0a).
 */

type Db = Prisma.TransactionClient;

export const MANDATE_OBSERVER = "pm.management-mandate";

export type MandateSyncResult = {
  unitId: string;
  created: number;
  changed: number;
  /** Mandates that went from open to closed in this call. */
  closedNow: number;
  /** Fee rows given a Mandate for the first time. */
  feeRowsAttached: number;
  /** Closed Mandates given their frozen terms (the live terms at closing, or today's terms for a backfilled closed Mandate). */
  feeTermsFrozen: number;
  /** Fee rows moved from a closing Mandate to the open one. */
  feeRowsMoved: number;
  notes: string[];
};

const OWNERSHIP_SELECT = { id: true, ownerId: true, personId: true, startDate: true, endDate: true, isActive: true, isDeleted: true, ownerShare: true } as const;

/**
 * Brings one Unit's Mandates (and its fee rows' Mandate links) in line with its Ownership rows.
 * Idempotent: a Unit already in line gets nothing. `dryRun` plans and counts without writing.
 */
export async function syncMandatesForUnit(
  db: Db,
  args: { unitId: string; companyId: string; origin: SyncOrigin; now?: Date; dryRun?: boolean },
): Promise<MandateSyncResult> {
  const { unitId, companyId } = args;
  const now = args.now ?? new Date();
  const [unit, ownerships, mandates, lease] = await Promise.all([
    db.unit.findUnique({ where: { id: unitId }, select: { createdAt: true, isDeleted: true } }),
    db.ownership.findMany({ where: { unitId, companyId }, select: OWNERSHIP_SELECT, orderBy: [{ startDate: "asc" }, { id: "asc" }] }),
    db.managementMandate.findMany({
      where: { unitId, companyId },
      select: { id: true, ownershipId: true, startDate: true, endDate: true, isActive: true, isDeleted: true, periodApportionment: true },
      orderBy: [{ startDate: "asc" }, { id: "asc" }],
    }),
    db.lease.findFirst({ where: { unitId, companyId, isDeleted: false }, orderBy: { startDate: "asc" }, select: { startDate: true } }),
  ]);
  if (!unit) throw new Error(`Unit ${unitId} not found`);
  const unitStart = unitFirstDate({
    unitCreatedAt: unit.createdAt,
    ownershipStarts: ownerships.filter((o) => !o.isDeleted).map((o) => o.startDate),
    leaseStarts: lease ? [lease.startDate] : [],
  });
  const plan = planMandates({ ownerships, mandates, unitStart, now, origin: args.origin, unitDeleted: unit.isDeleted });
  const result: MandateSyncResult = {
    unitId,
    created: plan.create.length,
    changed: plan.change.length,
    closedNow: 0,
    feeRowsAttached: 0,
    feeTermsFrozen: 0,
    feeRowsMoved: 0,
    notes: plan.notes,
  };
  const wasOpen = new Set(mandates.filter((m) => m.isActive && !m.isDeleted).map((m) => m.id));
  // ADR-025 copies the terms across a change of Owner, and ADR-046 makes the period-apportionment setting
  // a term of the Mandate: the next Mandate inherits it from the one open before this call (ledger review D5).
  const inheritedSetting = mandates.find((m) => wasOpen.has(m.id))?.periodApportionment;
  const closingIds = plan.change.filter((c) => wasOpen.has(c.id) && !c.isActive).map((c) => c.id);
  result.closedNow = closingIds.length;
  if (args.dryRun) return result;

  const rows = await db.unitFeeSettings.findMany({ where: { unitId, companyId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const termsOf = (row: (typeof rows)[number]) => ({ serviceFeeType: row.serviceFeeType, serviceFeeValue: row.serviceFeeValue, additionalFees: row.additionalFees }) as Prisma.InputJsonObject;
  // The live terms before anything moves: the first live row of a Mandate, or of the Unit when no row has a Mandate yet.
  const liveTermsOn = (mandateId: string | null) => rows.find((r) => !r.isDeleted && r.mandateId === mandateId);
  const todays = liveTermsOn(null) ?? rows.find((r) => !r.isDeleted && r.mandateId !== null && !closingIds.includes(r.mandateId) && wasOpen.has(r.mandateId)) ?? closingIds.map(liveTermsOn).find(Boolean);

  // The one-active-Mandate index refuses a second open Mandate; the refusal is named, so a route can
  // answer 409 and the caller's transaction rolls the Ownership change back with it (ledger review D2).
  const refused = (e: unknown) => ((e as { code?: string })?.code === "P2002" ? new OneActiveMandateError(unitId, e as Error) : e);

  // ---- 1. Changes: a Mandate that closes now freezes the live terms it held.
  for (const c of plan.change) {
    const closingNow = closingIds.includes(c.id);
    const frozen = closingNow ? liveTermsOn(c.id) : undefined;
    await db.managementMandate
      .update({
        where: { id: c.id },
        // A Mandate that held no terms keeps null (the schema default): no Json sentinel is written.
        data: { endDate: c.endDate, isActive: c.isActive, isDeleted: c.isDeleted, ...(frozen ? { closedFeeTerms: termsOf(frozen) } : {}) },
      })
      .catch((e) => Promise.reject(refused(e)));
    if (frozen) result.feeTermsFrozen += 1;
  }
  // ---- 2. Creates: a closed Owner Mandate written by the backfill carries today's terms (ADR-025, feesAreAssumed).
  for (const d of plan.create) {
    // Only the backfill knows no better than today's terms (ADR-025); a closed Mandate recorded live keeps null: unknown.
    const carriesTodays = args.origin === "BACKFILL" && !d.isActive && d.ownershipId && !d.isDeleted;
    await db.managementMandate
      .create({
        data: {
          companyId,
          unitId,
          ...d,
          ...(inheritedSetting ? { periodApportionment: inheritedSetting } : {}),
          ...(carriesTodays && todays ? { closedFeeTerms: termsOf(todays) } : {}),
        },
        select: { id: true },
      })
      .catch((e) => Promise.reject(refused(e)));
    if (carriesTodays && todays) result.feeTermsFrozen += 1;
  }

  // ---- 3. Fee rows follow the open Mandate (no row is ever copied: ids and updatedAt stay as they were).
  // A live row belongs on the open Mandate and nowhere else: it is moved off a Mandate closing now, and
  // recovered from any closed one it was left on by an interrupted earlier sync (ledger review D1). A
  // soft-deleted row is history and stays where it is, unless it has no Mandate yet (the backfill).
  const open = await db.managementMandate.findFirst({ where: { unitId, companyId, isActive: true, isDeleted: false }, select: { id: true } });
  if (open) {
    for (const row of rows) {
      if (row.mandateId === open.id) continue;
      const moving = row.mandateId !== null && !row.isDeleted;
      const attaching = row.mandateId === null;
      if (!moving && !attaching) continue;
      await db.unitFeeSettings.update({ where: { id: row.id }, data: { mandateId: open.id, updatedAt: row.updatedAt } });
      row.mandateId = open.id;
      if (moving) result.feeRowsMoved += 1;
      else result.feeRowsAttached += 1;
    }
  }
  return result;
}

/** The Unit's open Mandate (one at most: the partial unique index), or null. */
export async function activeMandateForUnit(db: Db, unitId: string, companyId: string) {
  return db.managementMandate.findFirst({ where: { unitId, companyId, isActive: true, isDeleted: false } });
}

/** The open Mandate, opening one (RECORDED; the Company's when no Owner is active) if the Unit has none yet. */
export async function ensureOpenMandate(db: Db, unitId: string, companyId: string) {
  const existing = await activeMandateForUnit(db, unitId, companyId);
  if (existing) return existing;
  await syncMandatesForUnit(db, { unitId, companyId, origin: "RECORDED" });
  const opened = await activeMandateForUnit(db, unitId, companyId);
  if (!opened) throw new Error(`Unit ${unitId} has no open Management Mandate and none could be opened`);
  return opened;
}

/**
 * The live fee terms of the Unit's open Mandate (the fee a Payment takes: the Mandate active at
 * payment time), or null when the Unit has no open Mandate or its open Mandate has no live terms
 * (a soft-deleted row means no fee, ADR-040 H6).
 *
 * It refuses, rather than answering null, when a live row exists anywhere but on the open Mandate
 * (on a closed one, or under no Mandate): by design that state never arises, so a money path must not
 * post fee 0 on it (ledger review D1). The next Mandate sync of the Unit recovers the row.
 */
export async function feeSettingsForUnit(db: Db, unitId: string, companyId: string) {
  const open = await activeMandateForUnit(db, unitId, companyId);
  const live = await db.unitFeeSettings.findMany({
    where: { unitId, companyId, isDeleted: false },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const stranded = live.filter((r) => !open || r.mandateId !== open.id);
  if (stranded.length) throw new FeeTermsStrandedError(unitId, open?.id ?? null, stranded.map((r) => r.id));
  if (!open) return null;
  return live[0] ?? null;
}

/**
 * The Unit would have two open Mandates: two active Ownerships, which the core service never writes but
 * which an Ownership edit (PUT /ownerships/:id { isActive: true }) or two concurrent changes could ask for.
 * Before step 8 that edit was accepted (200) and left two active Ownerships, a data fault step 6's check
 * reports; one open Mandate per Unit makes it a 409, and the transaction the routes open leaves the
 * Ownership as it was (ledger review D2; RUN-DECISIONS S8-13).
 */
export class OneActiveMandateError extends ConflictError {
  readonly code = "ONE_ACTIVE_MANDATE";
  constructor(public readonly unitId: string, public readonly cause?: Error) {
    super(`Unit ${unitId} already has an active Ownership and an open Management Mandate; end it before making another one active`);
    this.name = "OneActiveMandateError";
  }
}

/** A live fee row off the Unit's open Mandate: a state the Mandate rules never produce, so no fee is computed from it. */
export class FeeTermsStrandedError extends Error {
  constructor(public readonly unitId: string, public readonly openMandateId: string | null, public readonly rowIds: string[]) {
    super(
      `Unit ${unitId} has ${rowIds.length} live fee row(s) ${openMandateId ? `off its open Management Mandate ${openMandateId}` : "and no open Management Mandate"} (${rowIds.join(", ")}); ` +
        "the fee cannot be read until the Unit's Mandates are synced",
    );
    this.name = "FeeTermsStrandedError";
  }
}

/** Nested-select filter for `Unit.feeSettings`: the live row of the Unit's open Mandate (with `take: 1`). */
export const ACTIVE_MANDATE_FEE_ROW_WHERE = {
  isDeleted: false,
  mandate: { is: { isActive: true, isDeleted: false } },
} satisfies Prisma.UnitFeeSettingsWhereInput;

/** Writes a fee row under the Unit's open Mandate (the seed and the fee-settings endpoint). */
export async function createFeeSettingsUnderMandate(
  db: Db,
  data: { companyId: string; unitId: string; serviceFeeType: "PERCENTAGE" | "FIXED"; serviceFeeValue: number; additionalFees: Prisma.InputJsonValue; isDeleted?: boolean },
) {
  const open = await ensureOpenMandate(db, data.unitId, data.companyId);
  return db.unitFeeSettings.create({ data: { ...data, mandateId: open.id } });
}

/**
 * Who is owed a rent period on a Unit, under its Mandate's period-apportionment setting (ADR-046),
 * through core's one implementation. A Unit with no open Mandate takes the default (WHOLE_PERIOD).
 */
export async function rentPeriodOwners(
  db: Db,
  args: { unitId: string; companyId: string; period: OwnershipPeriod },
): Promise<PeriodOwnersResult & { mandateId: string | null }> {
  const open = await activeMandateForUnit(db, args.unitId, args.companyId);
  const mode: PeriodApportionmentMode = open?.periodApportionment ?? DEFAULT_PERIOD_APPORTIONMENT;
  const ownerships = await db.ownership.findMany({ where: { unitId: args.unitId, companyId: args.companyId }, select: OWNERSHIP_SELECT });
  return { ...ownersForPeriod(ownerships, args.period, mode), mandateId: open?.id ?? null };
}

/**
 * Units (of `unitIds`, or the whole Company) whose Mandate on `day` apportions by days: the Mandate whose
 * span covers the day (start on or before it, end after it or none), whether it is still open or has since
 * closed, because a period is owed under the Mandate that held its first day (ledger review D5).
 */
export async function unitsWithProRataMandate(db: Db, companyId: string, day: Date, unitIds?: string[]): Promise<string[]> {
  const rows = await db.managementMandate.findMany({
    where: {
      companyId,
      isDeleted: false,
      periodApportionment: "PRO_RATA",
      startDate: { lte: day },
      OR: [{ endDate: null }, { endDate: { gt: day } }],
      ...(unitIds ? { unitId: { in: unitIds } } : {}),
    },
    select: { unitId: true },
  });
  return [...new Set(rows.map((r) => r.unitId))].sort();
}

/** Phase 0 has no pro-rata Management Charge; a Mandate set to PRO_RATA is refused, never billed whole in silence. */
export class ProRataNotSupportedError extends Error {
  constructor(public readonly unitIds: string[]) {
    super(`Pro-rata period apportionment is set on ${unitIds.length} Unit(s) but Phase 0 bills Management Charges by whole period only: ${unitIds.join(", ")}`);
    this.name = "ProRataNotSupportedError";
  }
}

// Wire the Mandate to Ownership writes (see the file comment). Keyed, so a second import is a no-op.
registerOwnershipObserver(MANDATE_OBSERVER, async (db, write) => {
  await syncMandatesForUnit(db, { unitId: write.unitId, companyId: write.companyId, origin: "RECORDED" });
});
