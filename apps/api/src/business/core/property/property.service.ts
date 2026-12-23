/**
 * Core Property writes (ADR-006). Phase 0 keeps one Property per Building (1:1): the Building
 * writers call these so a Building or Unit created after the step 3 backfill is linked the same
 * way the backfill links existing ones. Nothing reads Property yet, and no response shows it
 * (src/lib/prisma-client-options.ts hides the new link fields, ADR-018).
 */
import type { Prisma } from "@prisma/client";
import type { BackfillClient } from "./property-backfill";

type Tx = Prisma.TransactionClient;

/** The Property for a Building that is being created. The caller puts the id on the Building. */
export async function createPropertyForBuildingTx(
  tx: Tx,
  input: { companyId: string; name: string },
): Promise<string> {
  const property = await tx.property.create({
    data: { companyId: input.companyId, name: input.name },
    select: { id: true },
  });
  return property.id;
}

/**
 * The Building's propertyId, creating and linking its Property first if it has none (a Building
 * created before the backfill ran). Idempotent; the Building's updatedAt is kept, as in the
 * backfill. Returns null when the Building does not exist.
 */
export async function ensureBuildingProperty(db: BackfillClient, buildingId: string): Promise<string | null> {
  const select = { id: true, companyId: true, name: true, isDeleted: true, propertyId: true, updatedAt: true } as const;
  const found = await db.building.findFirst({ where: { id: buildingId }, select });
  if (!found) return null;
  if (found.propertyId) return found.propertyId;
  return db.$transaction(async (tx) => {
    const b = await tx.building.findFirst({ where: { id: buildingId }, select });
    if (!b) return null;
    if (b.propertyId) return b.propertyId;
    const property = await tx.property.create({
      data: { companyId: b.companyId, name: b.name, isDeleted: b.isDeleted },
      select: { id: true },
    });
    await tx.building.update({
      where: { id: b.id },
      data: { propertyId: property.id, updatedAt: b.updatedAt },
      select: { id: true },
    });
    return property.id;
  });
}

/** A Building's Property carries its deleted flag (ADR-030). Called when a Building is soft-deleted. */
export async function syncBuildingPropertyDeletedFlag(db: Tx, buildingId: string): Promise<void> {
  const b = await db.building.findFirst({ where: { id: buildingId }, select: { propertyId: true, isDeleted: true } });
  if (!b?.propertyId) return;
  await db.property.updateMany({ where: { id: b.propertyId, isDeleted: !b.isDeleted }, data: { isDeleted: b.isDeleted } });
}
