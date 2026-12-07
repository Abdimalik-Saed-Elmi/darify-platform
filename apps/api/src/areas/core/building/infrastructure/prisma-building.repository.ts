import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { BUILDING_ADDRESS_ID_OMIT, rebuildBuildingAddressFields } from "@/areas/core/address/building-address-compat";
import { syncBuildingPropertyDeletedFlag } from "@/areas/core/property/property.service";
import type { BackfillClient } from "@/areas/core/property/property-backfill";
import { syncBuildingAddress } from "@/areas/core/address/address.service";
import { applyBuildingPin, PinInvalidError, PinOutOfCountryError, validateBuildingPin } from "@/areas/core/address/building-pin.service";
import { BuildingRuleError, type BuildingEditColumns, type BuildingPinChange, type BuildingPinReading, type BuildingRecord } from "../domain/building";
import type { BuildingStatusRepository } from "../application/toggle-building-status";
import type { BuildingDeletionRepository } from "../application/delete-building";
import type { BuildingEditRepository } from "../application/update-building";

/**
 * The Building rows, through the process's ONE Prisma client (src/lib/prisma.ts): on PostgreSQL it
 * carries the translation shim and the ADR-018 omit, so a row read here is the row the Express handler
 * read. Each call is the Express handler's own, unchanged (BuildingController.ts at the pinned ref).
 * Infrastructure is the only layer that reaches a Prisma delegate (layer-rule.ts).
 */
@Injectable()
export class PrismaBuildingRepository implements BuildingStatusRepository, BuildingDeletionRepository, BuildingEditRepository {
  async findLive(companyId: string, buildingId: string): Promise<BuildingRecord | null> {
    return (await prisma.building.findFirst({ where: { id: buildingId, companyId, isDeleted: false } })) as BuildingRecord | null;
  }

  async setActive(buildingId: string, isActive: boolean): Promise<BuildingRecord> {
    const updated = await prisma.building.update({
      where: { id: buildingId },
      data: { isActive },
      omit: BUILDING_ADDRESS_ID_OMIT,
    });
    // Address fields come from the Building's Address (ADR-029, the ADR-018 shim), rebuilt in place.
    await rebuildBuildingAddressFields(prisma, [updated]);
    return updated as unknown as BuildingRecord;
  }

  async countLiveUnits(buildingId: string): Promise<number> {
    return prisma.unit.count({ where: { buildingId, isDeleted: false } });
  }

  async softDelete(buildingId: string): Promise<void> {
    await prisma.building.update({ where: { id: buildingId }, data: { isDeleted: true } });
    // Its Property and Address carry the deleted flag (ADR-030), as the backfills do.
    await syncBuildingPropertyDeletedFlag(prisma, buildingId);
    await syncBuildingAddress(prisma as unknown as BackfillClient, buildingId);
  }

  async hasOtherHeadOffice(companyId: string, buildingId: string): Promise<boolean> {
    const otherHead = await prisma.building.findFirst({
      where: { companyId, isHeadOffice: true, isDeleted: false, id: { not: buildingId } },
    });
    return Boolean(otherHead);
  }

  /** The address area's pin check (brief 17), its refusal carried as the rule it is: 400 with its words and code. */
  async checkPin(companyId: string, pin: BuildingPinReading, country: string | null | undefined): Promise<void> {
    try {
      await validateBuildingPin(companyId, pin, country);
    } catch (e) {
      if (e instanceof PinOutOfCountryError || e instanceof PinInvalidError) throw new BuildingRuleError(e.code, e.message, 400);
      throw e;
    }
  }

  async update(buildingId: string, columns: BuildingEditColumns): Promise<BuildingRecord> {
    const updated = await prisma.building.update({
      where: { id: buildingId },
      data: columns as Prisma.BuildingUpdateInput,
      omit: BUILDING_ADDRESS_ID_OMIT,
    });
    // The old address fields are written above as before; the Address is kept equal to them (ADR-029), and
    // the response reads it back through the ADR-018 shim.
    await syncBuildingAddress(prisma as unknown as BackfillClient, buildingId);
    await rebuildBuildingAddressFields(prisma, [updated]);
    return updated as unknown as BuildingRecord;
  }

  /** A manager's assignments bound the pin's Building too (the address area's own scope check). */
  async applyPin(companyId: string, buildingId: string, pin: BuildingPinReading | null, managerBuildingIds?: string[]): Promise<BuildingPinChange> {
    return applyBuildingPin(prisma, { companyId, buildingId, pin, scope: managerBuildingIds ? { buildingIds: managerBuildingIds } : undefined });
  }
}
