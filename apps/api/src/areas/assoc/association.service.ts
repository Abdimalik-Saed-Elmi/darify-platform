import type { PeriodApportionment, Prisma } from "@prisma/client";
import { quotaScheduleFailures, quotaSumOn, type QuotaInput } from "@/areas/assoc/quota-rules";
import { ConflictError, NotFoundError, ValidationError } from "@/utils/errors";

/**
 * STUB of section B (b8-b at 07:10), for section I: the part of B's Association service the
 * handover calls, copied unchanged (changeMembership and what it uses). B's service is the ONLY
 * writer of AssocUnit and ParticipationQuota; integration replaces this file with B's whole file.
 */

type Db = Prisma.TransactionClient;

/** Effective dates are calendar days: the UTC midnight of the day given (the pm/core day key). */
export function toUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export type AssociationDetails = {
  name: string;
  propertyId?: string | null;
  periodApportionment?: PeriodApportionment;
  moneyAccountId?: string | null;
};

export type MembershipChange = {
  companyId: string;
  associationId: string;
  effectiveFrom: Date;
  /** Units to attach on effectiveFrom. */
  attach?: string[];
  /** Units to detach on effectiveFrom. */
  detach?: string[];
  /** The complete new schedule, for every Unit attached on effectiveFrom. */
  quotas: QuotaInput[];
  byUserId?: string | null;
};

async function loadAssociation(db: Db, companyId: string, associationId: string) {
  const a = await db.association.findFirst({ where: { id: associationId, companyId, isDeleted: false } });
  if (!a) throw new NotFoundError("Association not found");
  return a;
}

async function assertUnitsInCompany(db: Db, companyId: string, unitIds: string[], propertyId: string | null) {
  if (!unitIds.length) return;
  const units = await db.unit.findMany({ where: { id: { in: unitIds }, companyId, isDeleted: false }, select: { id: true, propertyId: true } });
  const found = new Map(units.map((u) => [u.id, u]));
  const missing = unitIds.filter((id) => !found.has(id));
  if (missing.length) throw new ValidationError(`Unit(s) not found in your company: ${missing.join(", ")}`);
  if (propertyId) {
    const elsewhere = units.filter((u) => u.propertyId !== propertyId).map((u) => u.id);
    if (elsewhere.length) throw new ValidationError(`Unit(s) not on the Association's Property: ${elsewhere.join(", ")}`);
  }
}

/**
 * Attaches and detaches Units and writes the new quota schedule, all effective from one day.
 * Refuses (and writes nothing the caller's transaction keeps) unless, on that day, the quotas
 * cover exactly the attached Units and sum to exactly 10000.
 */
export async function changeMembership(db: Db, change: MembershipChange): Promise<{ version: number }> {
  const association = await loadAssociation(db, change.companyId, change.associationId);
  const at = toUtcDay(change.effectiveFrom);
  const attach = [...new Set(change.attach ?? [])];
  const detach = [...new Set(change.detach ?? [])];
  const both = attach.filter((id) => detach.includes(id));
  if (both.length) throw new ValidationError(`Unit(s) both attached and detached: ${both.join(", ")}`);

  const latest = await db.participationQuota.findFirst({ where: { associationId: association.id }, orderBy: [{ version: "desc" }], select: { version: true, effectiveFrom: true } });
  if (latest && at.getTime() < latest.effectiveFrom.getTime()) {
    throw new ConflictError(`Changes only move forward: the schedule in force starts ${latest.effectiveFrom.toISOString().slice(0, 10)}, after ${at.toISOString().slice(0, 10)}.`);
  }

  const open = await db.assocUnit.findMany({ where: { associationId: association.id, effectiveTo: null } });
  const openByUnit = new Map(open.map((r) => [r.unitId, r]));
  const notAttached = detach.filter((id) => !openByUnit.has(id));
  if (notAttached.length) throw new ValidationError(`Unit(s) not attached to this Association: ${notAttached.join(", ")}`);
  const already = attach.filter((id) => openByUnit.has(id));
  if (already.length) throw new ConflictError(`Unit(s) already attached to this Association: ${already.join(", ")}`);
  await assertUnitsInCompany(db, change.companyId, attach, association.propertyId ?? null);
  if (attach.length) {
    // One Association at a time per Unit: no other Association's role row may still run on or after `at`.
    const others = await db.assocUnit.findMany({ where: { unitId: { in: attach }, associationId: { not: association.id } }, select: { unitId: true, effectiveTo: true } });
    const elsewhere = others.filter((r) => r.effectiveTo == null || r.effectiveTo.getTime() > at.getTime());
    if (elsewhere.length) throw new ConflictError(`Unit(s) already in another Association on or after ${at.toISOString().slice(0, 10)}: ${elsewhere.map((r) => r.unitId).join(", ")}`);
  }
  for (const id of detach) {
    const row = openByUnit.get(id)!;
    if (at.getTime() < row.effectiveFrom.getTime()) throw new ConflictError(`Unit ${id} cannot leave before it joined (${row.effectiveFrom.toISOString().slice(0, 10)}).`);
  }

  // The rule, checked before anything is written.
  const attachedOnDay = [...open.map((r) => r.unitId).filter((id) => !detach.includes(id)), ...attach];
  const failures = quotaScheduleFailures(change.quotas, attachedOnDay);
  if (failures.length) throw new ValidationError(`Participation Quotas refused: ${failures.join(" ")}`);

  for (const id of detach) {
    await db.assocUnit.update({ where: { id: openByUnit.get(id)!.id }, data: { effectiveTo: at, detachedById: change.byUserId ?? null }, select: { id: true } });
  }
  for (const unitId of attach) {
    await db.assocUnit.create({
      data: { companyId: change.companyId, associationId: association.id, unitId, effectiveFrom: at, effectiveTo: null /* section I fix */, attachedById: change.byUserId ?? null },
      select: { id: true },
    });
  }
  const version = (latest?.version ?? 0) + 1;
  await db.participationQuota.updateMany({ where: { associationId: association.id, effectiveTo: null }, data: { effectiveTo: at } });
  for (const q of change.quotas) {
    await db.participationQuota.create({
      data: { companyId: change.companyId, associationId: association.id, unitId: q.unitId, basisPoints: q.basisPoints, version, effectiveFrom: at, effectiveTo: null /* section I fix */, createdById: change.byUserId ?? null },
      select: { id: true },
    });
  }

  // Re-read and prove the invariant from what is stored, not from what was meant.
  const stored = await db.participationQuota.findMany({ where: { associationId: association.id }, select: { unitId: true, basisPoints: true, effectiveFrom: true, effectiveTo: true } });
  const sum = quotaSumOn(stored, at);
  if (sum !== 10_000) throw new Error(`Invariant broken after write: quotas in force on ${at.toISOString().slice(0, 10)} sum to ${sum}`);
  return { version };
}

