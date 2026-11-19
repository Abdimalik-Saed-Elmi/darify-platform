import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { createRentalProfileForNewUnit, splitRentalFields } from "@/areas/core/unit-rental-compat";
import type { BackfillClient } from "@/areas/core/property/property-backfill";
import { ensureBuildingProperty } from "@/areas/core/property/property.service";

/**
 * CREATING A UNIT, IN ONE PLACE (item Z, ticket 04's prefactor).
 *
 * The same prefactor ticket 03 needed for the Building, for the same reason: `createUnit` did the
 * whole job inline, so a spreadsheet import would have been a second create path that drifts from
 * the form - which is what the tenant import already is.
 *
 * What lives here is what a Unit cannot be created without:
 *   - its Building's Property (ADR-006), ensured before the Unit is written;
 *   - the floor rule, which is the BUILDING's rule and not the Unit's: a unit cannot be on floor 9
 *     of a four-storey building;
 *   - the unit type, which must belong to this Company;
 *   - the Unit and its RentalProfile (ADR-005) in ONE transaction, so there is no moment at which a
 *     Unit exists without one;
 *   - the size pair, where square feet wins and square metres are derived from it.
 *
 * NOT here, because they are the caller's: the plan limit (and units are never counted - the owner's
 * ruling of 16 November), the manager-scope refusal, the facility link, the HTTP shapes, the audit
 * entry, and the 409 a duplicate unit number produces at the database.
 */

type Tx = Prisma.TransactionClient;

/** Square feet to square metres, to two places. Moved from BuildingUnitController unchanged. */
export function sqftToSqm(sqft: number): number {
  return Math.round(sqft * 0.09290304 * 100) / 100;
}

/**
 * The size pair. Square feet is what people measure in here, so it wins and square metres follow
 * from it; square metres alone is kept as given. Moved unchanged.
 */
export function resolveSizeFields(body: { sizeSqm?: number | null; sizeSqft?: number | null }): {
  sizeSqm?: number;
  sizeSqft?: number;
} {
  if (body.sizeSqft != null && body.sizeSqft >= 0) {
    return { sizeSqft: body.sizeSqft, sizeSqm: body.sizeSqm ?? sqftToSqm(body.sizeSqft) };
  }
  if (body.sizeSqm != null && body.sizeSqm >= 0) {
    return { sizeSqm: body.sizeSqm };
  }
  return {};
}

export interface UnitCreateBody {
  unitNumber: string;
  floorNumber: number;
  unitType?: string;
  sizeSqm?: number | null;
  sizeSqft?: number | null;
  rooms?: number | null;
  bathrooms?: number | null;
  laundryRooms?: number | null;
  kitchens?: number | null;
  monthlyRent?: number | null;
  dailyRent?: number | null;
  weeklyRent?: number | null;
  biAnnualRent?: number | null;
  annualRent?: number | null;
  usagePurpose?: string | null;
  serviceChargeOverride?: number | null;
  electricityMeterSerial?: string | null;
  waterMeterSerial?: string | null;
}

/**
 * The form's own mapping from a validated create body to the Unit's columns, moved here from
 * BuildingUnitController so the spreadsheet import uses THE SAME mapping. Unchanged, including the
 * detail that an unnamed type becomes "Other".
 *
 * No status: a Unit's Occupancy is derived from its active Lease, and a new Unit has none, so it is
 * vacant (`Unit.status` defaults to AVAILABLE).
 */
export function unitFieldsFromCreateBody(body: UnitCreateBody) {
  const sizes = resolveSizeFields(body);
  return {
    unitNumber: body.unitNumber,
    floorNumber: body.floorNumber,
    unitType: body.unitType?.trim() || "Other",
    ...sizes,
    rooms: body.rooms ?? undefined,
    bathrooms: body.bathrooms ?? undefined,
    laundryRooms: body.laundryRooms ?? undefined,
    kitchens: body.kitchens ?? undefined,
    monthlyRent: body.monthlyRent ?? undefined,
    dailyRent: body.dailyRent ?? undefined,
    weeklyRent: body.weeklyRent ?? undefined,
    biAnnualRent: body.biAnnualRent ?? undefined,
    annualRent: body.annualRent ?? undefined,
    usagePurpose: body.usagePurpose ?? undefined,
    serviceChargeOverride: body.serviceChargeOverride ?? undefined,
    electricityMeterSerial: body.electricityMeterSerial ?? undefined,
    waterMeterSerial: body.waterMeterSerial ?? undefined,
  };
}

/**
 * Why this floor is not a floor of this building, in the words the form already uses, or null when
 * it is fine. Moved unchanged from BuildingUnitController's `validateUnitFloor`.
 */
export function floorRefusal(floorNumber: number, buildingFloors: number | null): string | null {
  if (floorNumber < 1) return "Floor must be at least 1";
  if (buildingFloors != null && buildingFloors >= 1 && floorNumber > buildingFloors) {
    return `Floor must be between 1 and ${buildingFloors} for this building`;
  }
  return null;
}

export interface UnitTypeInCompany {
  id: string;
  name: string;
  rooms: number | null;
  bathrooms: number | null;
  laundryRooms: number | null;
  kitchens: number | null;
  unitSizeSm: number | null;
}

/** Is this unit type this Company's? Moved from BuildingUnitController, same message. */
export async function assertUnitTypeInCompany(
  unitTypeId: string,
  companyId: string,
  db: Pick<Tx, "unitType"> = prisma,
): Promise<{ ok: false; message: string } | { ok: true; unitType: UnitTypeInCompany }> {
  const unitType = await db.unitType.findFirst({
    where: { id: unitTypeId, companyId, isDeleted: false },
    select: {
      id: true,
      name: true,
      rooms: true,
      bathrooms: true,
      laundryRooms: true,
      kitchens: true,
      unitSizeSm: true,
    },
  });
  if (!unitType) return { ok: false, message: "Unit type not found for this company" };
  return { ok: true, unitType };
}

export interface CreatedUnit {
  id: string;
  unitNumber: string;
  [key: string]: unknown;
}

/**
 * Create one Unit, with its RentalProfile, under its Building's Property.
 *
 * `tx` is for the spreadsheet import, which creates a whole file inside one transaction so that a
 * failure at row 300 rolls back the 299 before it. Prisma has no nested interactive transaction, so
 * an open one is used as it is.
 */
export async function createUnitRecord(
  companyId: string,
  buildingId: string,
  fields: ReturnType<typeof unitFieldsFromCreateBody>,
  options: {
    facilityId?: string | null;
    unitTypeId?: string | null;
    include?: Prisma.UnitInclude;
    tx?: Tx;
    /**
     * The Building's Property, when the caller has already resolved it. The bulk screen creates up
     * to five hundred units at once and the Property is the same for all of them, so it asks once
     * rather than five hundred times; one unit on its own leaves this out.
     */
    propertyId?: string | null;
  } = {},
): Promise<CreatedUnit> {
  // Phase 0 step 3 (ADR-006): the Unit belongs to its Building's Property.
  const propertyId =
    options.propertyId !== undefined
      ? options.propertyId
      : await ensureBuildingProperty((options.tx ?? prisma) as unknown as BackfillClient, buildingId);

  const write = async (tx: Tx): Promise<CreatedUnit> => {
    const created = await tx.unit.create({
      data: {
        ...fields,
        ...(options.facilityId ? { facilityId: options.facilityId } : {}),
        ...(options.unitTypeId ? { unitTypeId: options.unitTypeId } : {}),
        companyId,
        buildingId,
        ...(propertyId ? { propertyId } : {}),
      },
      ...(options.include ? { include: options.include } : {}),
    });
    // Phase 0 step 9 (ADR-005): the rental fields live on pm's RentalProfile. The Unit columns
    // written above are the ADR-018 mirror, with the same values (unit-rental-compat.ts).
    await createRentalProfileForNewUnit(tx, created, splitRentalFields(fields).rental);
    return created as CreatedUnit;
  };

  return options.tx ? write(options.tx) : prisma.$transaction(write);
}
