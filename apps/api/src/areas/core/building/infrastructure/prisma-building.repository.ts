import { Injectable } from "@nestjs/common";
import prisma from "@/lib/prisma";
import { BUILDING_ADDRESS_ID_OMIT, rebuildBuildingAddressFields } from "@/areas/core/address/building-address-compat";
import type { BuildingRecord } from "../domain/building";
import type { BuildingStatusRepository } from "../application/toggle-building-status";

/**
 * The Building rows, through the process's ONE Prisma client (src/lib/prisma.ts): on PostgreSQL it
 * carries the translation shim and the ADR-018 omit, so a row read here is the row the Express handler
 * read. Each call is the Express handler's own, unchanged (BuildingController.ts at the pinned ref).
 * Infrastructure is the only layer that reaches a Prisma delegate (layer-rule.ts).
 */
@Injectable()
export class PrismaBuildingRepository implements BuildingStatusRepository {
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
}
