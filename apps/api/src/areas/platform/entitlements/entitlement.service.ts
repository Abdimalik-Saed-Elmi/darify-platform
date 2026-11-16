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
import { isSwitchedCapability, MODULE_CATALOGUE, SWITCHED_CAPABILITIES, type SwitchedCapability } from "./catalogue";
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
    readonly code: "UNKNOWN_CAPABILITY" | "CAPABILITY_NOT_SWITCHED" | "STATUS_NOT_WRITABLE_IN_PHASE_0" | "UNKNOWN_SOURCE" | "REASON_REQUIRED" | "ACTOR_NOT_PLATFORM_STAFF" | "COMPANY_NOT_FOUND" | "BAD_DATES" | "NO_CHANGE",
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

export async function readEntitlement(db: Db, companyId: string, capability: SwitchedCapability): Promise<EntitlementRow | null> {
  return (await db.entitlement.findFirst({ where: { companyId, capability }, select: ENTITLEMENT_SELECT })) as EntitlementRow | null;
}

/** Layer 1's one answer for one capability (ADR-043). Fails closed on a missing Company id. */
export async function companyCurrentUse(companyId: string | null | undefined, capability: SwitchedCapability, at: Date = new Date(), db: Db = prisma as unknown as Db): Promise<CurrentUse> {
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
  if (input.capability === "pm") throw new EntitlementRuleError("CAPABILITY_NOT_SWITCHED", "Property Management is not switched in Phase 0 (ADR-027).");
  if (!isSwitchedCapability(input.capability)) throw new EntitlementRuleError("UNKNOWN_CAPABILITY", `Unknown capability: ${String(input.capability)}`);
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
      after = (await tx.entitlement.update({
        where: { id: before.id },
        data: { status, source, startsOn, endsOn },
        select: ENTITLEMENT_SELECT,
      })) as EntitlementRow;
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
