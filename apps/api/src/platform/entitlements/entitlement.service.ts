/**
 * The Entitlement store (Phase 0 step 12, built early on a spike: SW-RD-1; ADR-041(b), ADR-043).
 * Platform. The ONLY writer of Entitlement and EntitlementChange.
 *
 * - Read on every request (`readEntitlement`, `companyCurrentUse`): no cache, so a change made by
 *   platform staff takes effect on the Company's next request.
 * - Separate from billing: nothing here reads a plan, a membership or a payment. Billing will call
 *   `setEntitlement` later with its payment reference; tonight only platform staff do (R7-SW-1).
 * - Every change writes one EntitlementChange in the SAME transaction, with the actor and a required
 *   reason. EntitlementChange is append-only: this file only ever `create`s it, and the architecture
 *   test forbids update, upsert and delete on its delegate anywhere in src (brief 9 SW rule).
 * - Phase 0 writes only `active` (ADR-043, narrowed 16 Nov 2026: `read_only` is withdrawn, so
 *   switching a module off is `suspended` - a decision with a reason and a name against it).
 *   pm is not switched (ADR-027), so its
 *   Entitlement is not written here at all.
 */
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { uniqueViolationTarget } from "@/lib/unique-violation";
import { isCapabilityKey, MODULE_CATALOGUE, SWITCHED_CAPABILITIES, type CapabilityKey, type SwitchedCapability } from "./catalogue";
import {
  currentUse,
  ENTITLEMENT_SOURCES,
  PHASE_0_WRITABLE_STATUSES,
  type CurrentUse,
  type EntitlementSourceValue,
  type EntitlementStatusValue,
} from "./current-use";

type Db = Prisma.TransactionClient;

export class EntitlementRuleError extends Error {
  constructor(
    readonly code: "UNKNOWN_CAPABILITY" | "CAPABILITY_NOT_SWITCHED" | "STATUS_NOT_WRITABLE_IN_PHASE_0" | "UNKNOWN_SOURCE" | "REASON_REQUIRED" | "ACTOR_NOT_PLATFORM_STAFF" | "COMPANY_NOT_FOUND" | "BAD_DATES" | "NO_CHANGE" | "CHANGED_MEANWHILE",
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
    this.name = "EntitlementRuleError";
  }
}

const ENTITLEMENT_SELECT = { id: true, companyId: true, capability: true, source: true, status: true, startsOn: true, endsOn: true, trialEndsOn: true, createdAt: true, updatedAt: true } as const;

export type EntitlementRow = {
  id: string;
  companyId: string;
  capability: string;
  source: EntitlementSourceValue;
  status: EntitlementStatusValue;
  startsOn: Date;
  endsOn: Date | null;
  trialEndsOn: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export async function readEntitlement(db: Db, companyId: string, capability: CapabilityKey): Promise<EntitlementRow | null> {
  return (await db.entitlement.findFirst({ where: { companyId, capability }, select: ENTITLEMENT_SELECT })) as EntitlementRow | null;
}

/** Layer 1's one answer for one capability (ADR-043). Fails closed on a missing Company id. */
export async function companyCurrentUse(companyId: string | null | undefined, capability: CapabilityKey, at: Date = new Date(), db: Db = prisma as unknown as Db): Promise<CurrentUse> {
  if (!companyId) return { use: "none", reason: "NO_ENTITLEMENT", warning: null };
  return currentUse(await readEntitlement(db, companyId, capability), at);
}

/** Current Use of every switched capability, in one read. */
export async function companyCurrentUses(companyId: string | null | undefined, at: Date = new Date(), db: Db = prisma as unknown as Db): Promise<Record<SwitchedCapability, CurrentUse>> {
  const rows = companyId
    ? ((await db.entitlement.findMany({ where: { companyId, capability: { in: [...SWITCHED_CAPABILITIES] } }, select: ENTITLEMENT_SELECT })) as EntitlementRow[])
    : [];
  const out = {} as Record<SwitchedCapability, CurrentUse>;
  for (const cap of SWITCHED_CAPABILITIES) out[cap] = currentUse(rows.find((r) => r.capability === cap) ?? null, at);
  return out;
}

/** The capabilities whose Current Use is `none` for the Company: their traces are hidden from it. */
export async function capabilitiesWithNoUse(companyId: string | null | undefined, at: Date = new Date(), db: Db = prisma as unknown as Db): Promise<SwitchedCapability[]> {
  const uses = await companyCurrentUses(companyId, at, db);
  return SWITCHED_CAPABILITIES.filter((c) => uses[c].use === "none");
}

export type SetEntitlementInput = {
  companyId: string;
  capability: unknown;
  status: unknown;
  source?: unknown;
  startsOn?: Date | null;
  endsOn?: Date | null;
  reason: unknown;
  paymentRef?: string | null;
  actor: { userId: string; role: string };
};

/**
 * Create or change a Company's Entitlement, with its EntitlementChange, in one transaction.
 * Platform staff only (ADR-027): the actor must be a GLOBAL_ADMIN. A Company admin cannot reach this
 * function through any route (no admin route calls it), and is refused here as well.
 */
export async function setEntitlement(input: SetEntitlementInput, db: { $transaction: <T>(fn: (tx: Db) => Promise<T>) => Promise<T> } = prisma as never) {
  if (input.actor.role !== "GLOBAL_ADMIN") throw new EntitlementRuleError("ACTOR_NOT_PLATFORM_STAFF", "Only platform staff may change a Company's Entitlement.", 403);
  /*
   * `pm` WAS REFUSED HERE until 16 November 2026, 20:30, with "Property Management is not switched in
   * Phase 0 (ADR-027)". The owner bought the write gate that evening, and a gate that can never be
   * switched off can never fire: an association-only company is precisely a company whose `pm`
   * Entitlement is `suspended`, and only this function can write that. So the refusal is lifted, and
   * ADR-027 is amended rather than worked around.
   *
   * Nothing else about this function relaxes. Platform staff only, a reason required, one
   * EntitlementChange in the same transaction, and `suspended` is a decision with a name against it.
   */
  if (!isCapabilityKey(input.capability)) throw new EntitlementRuleError("UNKNOWN_CAPABILITY", `Unknown capability: ${String(input.capability)}`);
  const capability = input.capability;
  if (!PHASE_0_WRITABLE_STATUSES.includes(input.status as EntitlementStatusValue)) {
    throw new EntitlementRuleError("STATUS_NOT_WRITABLE_IN_PHASE_0", `Phase 0 writes only ${PHASE_0_WRITABLE_STATUSES.join(" and ")} (ADR-043).`);
  }
  const status = input.status as EntitlementStatusValue;
  const sourceIn = input.source ?? "manual_override";
  if (!ENTITLEMENT_SOURCES.includes(sourceIn as EntitlementSourceValue)) throw new EntitlementRuleError("UNKNOWN_SOURCE", `Unknown source: ${String(sourceIn)}`);
  const source = sourceIn as EntitlementSourceValue;
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!reason) throw new EntitlementRuleError("REASON_REQUIRED", "A reason is required for every Entitlement change (ADR-043).");
  if (input.startsOn && input.endsOn && input.endsOn.getTime() <= input.startsOn.getTime()) throw new EntitlementRuleError("BAD_DATES", "endsOn must be after startsOn.");

  /*
   * TWO CHANGES AT ONCE. Each reads the Entitlement, then writes it. The write is conditional on the row still being
   * what was read, and the first Entitlement of a capability is held by its unique key, so of two requests that read
   * the same row only one writes it; the other starts again from the row as it now is. Asking for what the row now
   * holds is then the no-change refusal (409), and one change row is written, not two.
   */
  for (let attempt = 1; ; attempt++) {
    try {
      return await setEntitlementOnce(input, { capability, status, source, reason }, db);
    } catch (err) {
      const lost = err instanceof ChangedMeanwhile || uniqueViolationTarget(err) !== null;
      if (!lost) throw err;
      if (attempt >= 3) throw new EntitlementRuleError("CHANGED_MEANWHILE", "The Entitlement was changed by another request at the same moment. Reload it and try again.", 409);
    }
  }
}

/** The row read was changed by another request before this one could write it. */
class ChangedMeanwhile extends Error {}

async function setEntitlementOnce(
  input: SetEntitlementInput,
  checked: { capability: CapabilityKey; status: EntitlementStatusValue; source: EntitlementSourceValue; reason: string },
  db: { $transaction: <T>(fn: (tx: Db) => Promise<T>) => Promise<T> },
) {
  const { capability, status, source, reason } = checked;
  return db.$transaction(async (tx) => {
    const company = await tx.company.findFirst({ where: { id: input.companyId }, select: { id: true } });
    if (!company) throw new EntitlementRuleError("COMPANY_NOT_FOUND", "Company not found", 404);
    const before = await readEntitlement(tx, input.companyId, capability);
    let after: EntitlementRow;
    if (!before) {
      after = (await tx.entitlement.create({
        data: {
          companyId: input.companyId,
          capability,
          source,
          status,
          startsOn: input.startsOn ?? new Date(),
          endsOn: input.endsOn ?? null,
          trialEndsOn: null,
        },
        select: ENTITLEMENT_SELECT,
      })) as EntitlementRow;
    } else {
      const startsOn = input.startsOn ?? before.startsOn;
      const endsOn = input.endsOn === undefined ? before.endsOn : input.endsOn;
      if (before.status === status && before.source === source && before.startsOn.getTime() === startsOn.getTime() && (before.endsOn?.getTime() ?? null) === (endsOn?.getTime() ?? null)) {
        throw new EntitlementRuleError("NO_CHANGE", "The Entitlement already has this status, source and dates.", 409);
      }
      const written = await tx.entitlement.updateMany({
        where: { id: before.id, status: before.status, source: before.source, startsOn: before.startsOn, endsOn: before.endsOn },
        data: { status, source, startsOn, endsOn },
      });
      if (written.count !== 1) throw new ChangedMeanwhile();
      after = (await tx.entitlement.findFirst({ where: { id: before.id }, select: ENTITLEMENT_SELECT })) as EntitlementRow;
    }
    const change = await tx.entitlementChange.create({
      data: {
        entitlementId: after.id,
        companyId: input.companyId,
        capability,
        fromStatus: before?.status ?? null,
        toStatus: status,
        fromSource: before?.source ?? null,
        toSource: source,
        actorUserId: input.actor.userId,
        reason,
        paymentRef: input.paymentRef ?? null,
      },
    });
    return { entitlement: after, change, currentUse: currentUse(after, new Date()) };
  });
}

/** Every switched capability of a Company: its Entitlement (or none), its Current Use, and its log. */
export async function describeCompanyEntitlements(companyId: string, at: Date = new Date(), db: Db = prisma as unknown as Db) {
  const [rows, changes] = await Promise.all([
    db.entitlement.findMany({ where: { companyId }, select: ENTITLEMENT_SELECT }) as Promise<EntitlementRow[]>,
    db.entitlementChange.findMany({ where: { companyId }, orderBy: { at: "asc" } }),
  ]);
  /*
   * THE SWITCHED CAPABILITIES ONLY, and pm is deliberately not here although `setEntitlement` now
   * accepts it (20:30, ruling 2). This function feeds TWO screens - platform staff's entitlement view
   * and the Company administrator's own module-access page - and adding pm to it put a "Property
   * Management: none" row on the Company's page, which is both wrong (pm has no per-user access to
   * grant) and alarming to read. The module-switch proof caught it.
   *
   * So platform staff can set pm but cannot yet SEE it here. That is a named gap in TO-OWNER, not a
   * silent one, and it is a smaller fault than changing what a paying Company is shown.
   */
  return SWITCHED_CAPABILITIES.map((capability) => {
    const entitlement = rows.find((r) => r.capability === capability) ?? null;
    return {
      capability,
      name: MODULE_CATALOGUE[capability].name,
      entitlement,
      currentUse: currentUse(entitlement, at),
      changes: changes.filter((c) => c.capability === capability),
    };
  });
}

/* ============================================================================================
 * THE PROPERTY MANAGEMENT BACKFILL (the owner, 16 November 2026, 18:45 - "the landmine first")
 *
 * He refused six days to make Property Management switchable and bought THIS instead, on its own,
 * because it is not a cost question:
 *
 *   "Every paying company holds PM today with no entitlement row, and a missing row reads as 'none'.
 *    ADR-027's backfill was never built. On the day anybody gates a PM route, every company and every
 *    manager loses Property Management - and the fix would arrive after the phone calls. It is a
 *    deploy landmine with a known fuse, and it does not need the other 48 hours to be worth closing."
 *
 * WHY IT CANNOT GO THROUGH setEntitlement. That function refuses `pm` outright
 * (CAPABILITY_NOT_SWITCHED, ADR-027: PM is not switched in Phase 0) and that refusal is correct and
 * stays. The backfill is the one deliberate exception, so it is a separate door with a narrower rule,
 * in the same file, so there is still ONE writer of the Entitlement store.
 *
 * WHAT IT MAY DO, and nothing else:
 *   - create a `pm` Entitlement for a Company that has NO `pm` row, active, source `plan`, open-ended;
 *   - write its EntitlementChange in the same transaction, with the reason given (ADR-043);
 *   - and that is all. It NEVER updates an existing row, never revokes, never suspends, never sets
 *     an end date. A company whose PM was deliberately ended is not quietly reinstated by a backfill.
 *
 * It starts on the Company's own createdAt rather than today, because the company HAS held PM since
 * it was created; saying otherwise would put a false start date in a store that other things read.
 * ============================================================================================ */

export type BackfillPmResult = {
  companyId: string;
  companyName: string;
  /** "created" - a row was written; "already-had-one" - left exactly as it was. */
  outcome: "created" | "already-had-one";
  existingStatus?: EntitlementStatusValue;
  startsOn?: Date;
};

/**
 * Give one Company the `pm` Entitlement it has always had in fact but never in the store.
 * Idempotent by construction: a Company that already has a `pm` row is returned untouched.
 */
export async function backfillPmEntitlementForCompany(
  input: { companyId: string; reason: string; actor: { userId: string; role: string } },
  db: { $transaction: <T>(fn: (tx: Db) => Promise<T>) => Promise<T> } = prisma as never,
): Promise<BackfillPmResult> {
  if (input.actor.role !== "GLOBAL_ADMIN") {
    throw new EntitlementRuleError("ACTOR_NOT_PLATFORM_STAFF", "Only platform staff may backfill an Entitlement.", 403);
  }
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!reason) throw new EntitlementRuleError("REASON_REQUIRED", "A reason is required for every Entitlement change (ADR-043).");

  return db.$transaction(async (tx) => {
    const company = await tx.company.findFirst({
      where: { id: input.companyId },
      select: { id: true, name: true, createdAt: true },
    });
    if (!company) throw new EntitlementRuleError("COMPANY_NOT_FOUND", "Company not found", 404);

    // Read the row whole and judge in TypeScript: a `pm` row of ANY status stops the backfill, and a
    // filter on status in the query would silently skip the ones that matter most.
    const existing = (await tx.entitlement.findFirst({
      where: { companyId: input.companyId, capability: "pm" },
      select: ENTITLEMENT_SELECT,
    })) as EntitlementRow | null;

    if (existing) {
      return {
        companyId: company.id,
        companyName: company.name,
        outcome: "already-had-one" as const,
        existingStatus: existing.status,
        startsOn: existing.startsOn,
      };
    }

    // The company has held PM since it existed, so that is the start date. Not today.
    const startsOn = company.createdAt ?? new Date();
    const created = (await tx.entitlement.create({
      data: {
        companyId: input.companyId,
        capability: "pm",
        source: "plan",
        status: "active",
        startsOn,
        endsOn: null,
        trialEndsOn: null,
      },
      select: ENTITLEMENT_SELECT,
    })) as EntitlementRow;

    await tx.entitlementChange.create({
      data: {
        entitlementId: created.id,
        companyId: input.companyId,
        capability: "pm",
        fromStatus: null,
        toStatus: "active",
        fromSource: null,
        toSource: "plan",
        actorUserId: input.actor.userId,
        reason,
        paymentRef: null,
      },
    });

    return {
      companyId: company.id,
      companyName: company.name,
      outcome: "created" as const,
      startsOn,
    };
  });
}
