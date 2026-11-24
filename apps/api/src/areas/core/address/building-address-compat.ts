/**
 * ADR-018 compatibility shim, part 2: Building address fields in responses are read from the
 * Building's Address record (ADR-029) and rebuilt in the old flat shape (`location`, `address`,
 * `streetAddress`, `city`, `state`, `postalCode`, `country`). Part 1 is FROZEN_RESPONSE_OMIT in
 * src/lib/prisma-client-options.ts.
 *
 * A reader asks for the Building's `addressId` next to the fields it already selects (spread
 * BUILDING_ADDRESS_ID_SELECT into a `select`, or pass BUILDING_ADDRESS_ID_OMIT as `omit` on a
 * whole-record read), then hands the Building objects to rebuildBuildingAddressFields before it
 * responds. Only the legacy keys the object already has are overwritten, and `addressId` is removed,
 * so every response keeps exactly its keys. A Building with no Address yet (not backfilled) keeps
 * the old values it was read with.
 *
 * Exit condition (ADR-018): at the end of Phase 1 the human decides whether the frontend moves to an
 * Address shape; step 13 drops the old fields from the schema, but not from these responses.
 */
import type { Prisma } from "@prisma/client";
import { ADDRESS_VALUES_SELECT, BUILDING_ADDRESS_FIELDS, LEGACY_BUILDING_ADDRESS_KEYS } from "./address";

type Tx = Prisma.TransactionClient;

/** Spread into a Building `select` that names any legacy address field. */
export const BUILDING_ADDRESS_ID_SELECT = { addressId: true } as const;
/** Pass as `omit` on a whole-Building read (the field is hidden by default, FROZEN_RESPONSE_OMIT). */
export const BUILDING_ADDRESS_ID_OMIT = { addressId: false } as const;

type BuildingLike = Record<string, unknown> & { addressId?: string | null };

/** Rewrites each Building's legacy address fields from its Address, in place, and drops addressId. */
export async function rebuildBuildingAddressFields(db: Pick<Tx, "address">, buildings: ReadonlyArray<object | null | undefined>): Promise<void> {
  const rows = buildings.filter((b): b is BuildingLike => !!b && typeof b === "object") as BuildingLike[];
  const ids = [...new Set(rows.map((b) => b.addressId).filter((id): id is string => typeof id === "string" && id.length > 0))];
  const addresses = ids.length
    ? await db.address.findMany({ where: { id: { in: ids } }, select: { id: true, ...ADDRESS_VALUES_SELECT } })
    : [];
  const byId = new Map(addresses.map((a) => [a.id, a as Record<string, unknown>]));
  for (const b of rows) {
    const a = typeof b.addressId === "string" ? byId.get(b.addressId) : undefined;
    if (a) {
      for (const k of LEGACY_BUILDING_ADDRESS_KEYS) {
        if (k in b) b[k] = (a[BUILDING_ADDRESS_FIELDS[k]] as string | null | undefined) ?? null;
      }
    }
    delete b.addressId;
  }
}
