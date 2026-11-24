/**
 * Core Address writes for Buildings (ADR-029). Until step 13 drops the old fields, the Building
 * writers keep writing them exactly as before AND keep the Building's Address equal to them. The
 * single writer of a Building's Address after the backfill is syncBuildingAddress.
 */
import type { Prisma } from "@prisma/client";
import type { BackfillClient } from "../property/property-backfill";
import {
  ADDRESS_VALUES_SELECT,
  addressValuesFromBuilding,
  BUILDING_ADDRESS_FIELDS,
  buildingAddressMismatches,
  type AddressValues,
  LEGACY_BUILDING_ADDRESS_SELECT,
  type LegacyBuildingAddressKey,
} from "./address";

type Tx = Prisma.TransactionClient;

/**
 * A new Address of the Company from its values (a missing value is stored as null). Never merged
 * with an Address that merely looks alike (ADR-029 amendment, ADR-003). Used for a Building's
 * Address and, from Brief 8, for a plot named on a title chain.
 */
export async function createAddressTx(tx: Tx, input: { companyId: string; values: Partial<AddressValues> }): Promise<string> {
  const values = {} as AddressValues;
  for (const k of Object.values(BUILDING_ADDRESS_FIELDS)) values[k] = input.values[k] ?? null;
  const address = await tx.address.create({ data: { companyId: input.companyId, ...values }, select: { id: true } });
  return address.id;
}

/** The Address for a Building being created, from the same values written to its old fields. */
export async function createBuildingAddressTx(
  tx: Tx,
  input: { companyId: string } & Partial<Record<LegacyBuildingAddressKey, string | null | undefined>>,
): Promise<string> {
  return createAddressTx(tx, { companyId: input.companyId, values: addressValuesFromBuilding(input) });
}

/**
 * Makes the Building's Address equal to its old address fields and deleted flag: updates it if it
 * differs, or creates and links one if the Building has none (kept updatedAt, as in the backfill).
 * Call after every write to a Building's address fields or deleted flag. Idempotent.
 */
export async function syncBuildingAddress(db: BackfillClient, buildingId: string): Promise<void> {
  const select = { id: true, companyId: true, isDeleted: true, addressId: true, updatedAt: true, ...LEGACY_BUILDING_ADDRESS_SELECT } as const;
  await db.$transaction(async (tx) => {
    const b = await tx.building.findFirst({ where: { id: buildingId }, select });
    if (!b) return;
    const values = addressValuesFromBuilding(b);
    const current = b.addressId
      ? await tx.address.findFirst({ where: { id: b.addressId }, select: { id: true, isDeleted: true, ...ADDRESS_VALUES_SELECT } })
      : null;
    if (current) {
      if (buildingAddressMismatches(b, current).length || current.isDeleted !== b.isDeleted) {
        await tx.address.update({ where: { id: current.id }, data: { ...values, isDeleted: b.isDeleted }, select: { id: true } });
      }
      return;
    }
    const address = await tx.address.create({ data: { companyId: b.companyId, isDeleted: b.isDeleted, ...values }, select: { id: true } });
    await tx.building.update({ where: { id: b.id }, data: { addressId: address.id, updatedAt: b.updatedAt }, select: { id: true } });
  });
}
