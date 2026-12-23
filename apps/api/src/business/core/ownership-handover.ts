import type { Prisma } from "@prisma/client";
import { ownershipHandover } from "@/business/core/unit-history.service";
import { ownershipsHeldOn } from "@/business/core/ownership-period";

/**
 * Brief 9 B1 (ledger review I, D7 and D1's standing check): "is there a handover between this day
 * and now, and who held the Unit on this day?" Core, read-only, Prisma reads of Ownership and Unit
 * Events only, so books and pm can ask it without reading each other or a Module.
 *
 * Why it exists. Today's money code resolves the Owner LIVE (findActiveUnitOwnerId; known-bugs row
 * 9, fixed in Phase 1). On a Unit sold through the handover, money for a day BEFORE the transfer,
 * posted AFTER it, would land on the buyer, where ADR-046 M6-Q1 says it is the seller's. Every check
 * that uses this is scoped to a handover lying between the day and now, so a Unit whose Owner
 * changed the old way keeps today's behaviour exactly (the golden master has no handover).
 *
 * Days are "YYYY-MM-DD" BUSINESS days (ledger review D6): the caller converts a stored date with
 * books' businessDay first. A handover's Ownership starts at UTC midnight of its transfer day
 * (core/unit-handover.ts), which is that day's key.
 */
type Db = Prisma.TransactionClient;

export type HandoverAfterDay = { ownershipId: string; saleRef: string; transferDate: string };

const dayStart = (day: string) => new Date(`${day}T00:00:00.000Z`);

/**
 * The first Ownership of the Unit that began by a handover strictly after `day` (so `day` was
 * still the seller's), or null. The transfer day itself is the buyer's ([start, end) periods).
 */
export async function handoverAfterDay(db: Db, args: { companyId: string; unitId: string; day: string }): Promise<HandoverAfterDay | null> {
  const later = await db.ownership.findMany({
    where: { companyId: args.companyId, unitId: args.unitId, isDeleted: false, startDate: { gt: dayStart(args.day) } },
    select: { id: true },
    orderBy: [{ startDate: "asc" }, { id: "asc" }],
  });
  for (const o of later) {
    const h = await ownershipHandover(db, o.id);
    if (h) return { ownershipId: o.id, saleRef: h.saleRef, transferDate: h.transferDate };
  }
  return null;
}

export type DayOwnerAcrossHandover = {
  handover: HandoverAfterDay;
  /**
   * The login (Ownership.ownerId) of the one Ownership that covered `day`, by core's own day test
   * (ownership-period.ts ownershipsHeldOn, the WHOLE_PERIOD rule when `day` is a period's first
   * day: ADR-046 M6-Q3, the default while pm has no Mandate). Null when that is not exactly one
   * whole (10000) Ownership: nobody, overlapping rows, or joint Owners. The caller refuses then.
   */
  ownerId: string | null;
};

/**
 * Null when no handover lies after `day` (the caller keeps today's live-Owner behaviour). Otherwise
 * the handover, and who held the Unit on `day`.
 */
export async function dayOwnerAcrossHandover(db: Db, args: { companyId: string; unitId: string; day: string }): Promise<DayOwnerAcrossHandover | null> {
  const handover = await handoverAfterDay(db, args);
  if (!handover) return null;
  const rows = await db.ownership.findMany({
    where: { companyId: args.companyId, unitId: args.unitId, isDeleted: false },
    select: { id: true, ownerId: true, personId: true, ownerShare: true, startDate: true, endDate: true, isActive: true, isDeleted: true },
  });
  const covering = ownershipsHeldOn(rows, dayStart(args.day));
  const one = covering.length === 1 && (covering[0].ownerShare ?? 10_000) === 10_000 ? covering[0] : null;
  return { handover, ownerId: one?.ownerId ?? null };
}
