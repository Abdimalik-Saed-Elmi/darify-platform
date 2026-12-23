import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { BUILDING_ADDRESS_ID_OMIT, rebuildBuildingAddressFields } from "@/business/core/address/building-address-compat";
import { createPropertyForBuildingTx, syncBuildingPropertyDeletedFlag } from "@/business/core/property/property.service";
import type { BackfillClient } from "@/business/core/property/property-backfill";
import { createBuildingAddressTx, syncBuildingAddress } from "@/business/core/address/address.service";
import { applyBuildingPin, PinInvalidError, PinOutOfCountryError, setAddressPin, validateBuildingPin } from "@/business/core/address/building-pin.service";
import { createRentalProfileForNewUnit } from "@/business/core/unit-rental-compat";
import { generateUnitsFromConfig } from "@/utils/unit-numbering";
import {
  BuildingRuleError,
  MAX_GENERATED_UNITS,
  type BuildingEditColumns,
  type BuildingPicture,
  type BuildingPinChange,
  type BuildingPinReading,
  type BuildingRecord,
  type UnitAutoGeneration,
} from "../domain/building";
import type { BuildingStatusRepository } from "../application/toggle-building-status";
import type { BuildingDeletionRepository } from "../application/delete-building";
import type { BuildingEditRepository } from "../application/update-building";
import type { BuildingPictureRepository } from "../application/upload-building-pictures";
import type { BuildingRegistrationRepository } from "../application/create-building";

/**
 * The Building rows, through the process's ONE Prisma client (src/lib/prisma.ts): on PostgreSQL it
 * carries the translation shim and the ADR-018 omit, so a row read here is the row the Express handler
 * read. Each call is the Express handler's own, unchanged (BuildingController.ts at the pinned ref).
 * Infrastructure is the only layer that reaches a Prisma delegate (layer-rule.ts).
 */
@Injectable()
export class PrismaBuildingRepository
  implements BuildingStatusRepository, BuildingDeletionRepository, BuildingEditRepository, BuildingPictureRepository, BuildingRegistrationRepository
{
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

  /** The cover's Document, as uploadBuildingImage wrote it. */
  async recordCoverDocument(input: { companyId: string; buildingId: string; buildingName: string; url: string; picture: BuildingPicture; uploadedById: string }): Promise<void> {
    await prisma.document.create({
      data: {
        name: `${input.buildingName} - Cover`,
        fileName: input.picture.originalname,
        description: `Cover image for ${input.buildingName}`,
        type: "BUILDING_COVER",
        url: input.url,
        fileSize: input.picture.size,
        fileType: input.picture.mimetype,
        status: "APPROVED",
        isRequired: false,
        uploadedById: input.uploadedById,
        companyId: input.companyId,
        buildingId: input.buildingId,
      },
    });
  }

  async setCover(buildingId: string, url: string): Promise<void> {
    await prisma.building.update({ where: { id: buildingId }, data: { imageUrl: url } });
  }

  /** A gallery picture's Document, as uploadBuildingGallery wrote it. */
  async recordGalleryDocument(input: { companyId: string; buildingId: string; buildingName: string; url: string; picture: BuildingPicture; uploadedById: string }): Promise<{ id: string; url: string; name: string }> {
    const doc = await prisma.document.create({
      data: {
        name: input.picture.originalname,
        fileName: input.picture.originalname,
        description: `Gallery image for ${input.buildingName}`,
        type: "BUILDING_GALLERY",
        url: input.url,
        fileSize: input.picture.size,
        fileType: input.picture.mimetype,
        status: "APPROVED",
        isRequired: false,
        uploadedById: input.uploadedById,
        companyId: input.companyId,
        buildingId: input.buildingId,
      },
    });
    return { id: doc.id, url: doc.url, name: doc.name };
  }

  // ---- #109 (B1): registering a Building - createBuilding and autoGenerateBuildingUnits at the pinned ref ----

  async hasHeadOffice(companyId: string): Promise<boolean> {
    const existingHeadOffice = await prisma.building.findFirst({ where: { companyId, isHeadOffice: true, isDeleted: false } });
    return Boolean(existingHeadOffice);
  }

  /**
   * Phase 0 step 3 (ADR-006): a new Building gets its own Property, as the backfill gave every existing one.
   * propertyId is not in the response (FROZEN_RESPONSE_OMIT, ADR-018). Phase 0 step 4 (ADR-029): and its Address,
   * from the same values as its old address fields; brief 17: the pin goes on the Address, in the same transaction.
   */
  async register(companyId: string, columns: BuildingEditColumns, pin: BuildingPinReading | null): Promise<{ building: BuildingRecord; propertyId: string }> {
    const { building, propertyId } = await prisma.$transaction(async (tx) => {
      const propertyId = await createPropertyForBuildingTx(tx, { companyId, name: columns.name as string });
      const addressId = await createBuildingAddressTx(tx, { companyId, ...(columns as Record<string, string | null | undefined>) });
      if (pin) await setAddressPin(tx, companyId, addressId, pin);
      const building = await tx.building.create({
        data: { ...(columns as Prisma.BuildingUncheckedCreateInput), isActive: true, companyId, propertyId, addressId },
        omit: BUILDING_ADDRESS_ID_OMIT,
      });
      return { building, propertyId };
    });
    // Address fields come from the Building's Address (ADR-029, ADR-018 shim).
    await rebuildBuildingAddressFields(prisma, [building]);
    return { building: building as unknown as BuildingRecord, propertyId };
  }

  /**
   * The layout, then the numbers (generateUnitsFromConfig), then ONE transaction: the Units, read back, and each
   * one's pm RentalProfile (Phase 0 step 9, ADR-005: no Unit without one; the monthlyRent column is the ADR-018
   * mirror). The layout's refusals are plain errors, as they were: they come after the Building is saved, so the
   * call answers 500 and leaves it.
   */
  async generateUnits(input: { buildingId: string; propertyId: string; companyId: string; floors: number; totalUnits?: number; autoGenerate: UnitAutoGeneration }): Promise<number> {
    const { buildingId, propertyId, companyId, floors, totalUnits, autoGenerate: config } = input;
    let unitsPerFloor: number[];
    if (config.unitsPerFloor && config.unitsPerFloor.length > 0) {
      unitsPerFloor = [...config.unitsPerFloor.slice(0, floors)];
      while (unitsPerFloor.length < floors) unitsPerFloor.push(0);
    } else if (totalUnits && totalUnits > 0) {
      const defaultFloor = config.defaultFloor ?? 1;
      if (defaultFloor < 1 || defaultFloor > floors) {
        throw new Error(`Default floor must be between 1 and ${floors}`);
      }
      unitsPerFloor = Array(floors).fill(0);
      unitsPerFloor[defaultFloor - 1] = totalUnits;
    } else {
      throw new Error("No units to generate — set per-floor unit counts or total units");
    }

    const generated = generateUnitsFromConfig({
      numberingScheme: config.numberingScheme ?? "sequential",
      unitPrefix: config.unitPrefix?.trim() ?? "",
      startNumber: config.startNumber ?? 1,
      padLength: config.padLength ?? 0,
      unitsPerFloor,
    });
    if (generated.length === 0) {
      throw new Error("No units to generate — set per-floor unit counts");
    }
    if (generated.length > MAX_GENERATED_UNITS) {
      throw new Error("Maximum 500 units per auto-generation batch");
    }

    const sizeSqm = config.defaultSizeSqft;
    const monthlyRent = config.defaultMonthlyRent;
    const rows = generated.map((unit) => ({
      unitNumber: unit.unitNumber,
      floorNumber: unit.floorNumber,
      unitType: "Other",
      companyId,
      buildingId,
      propertyId,
      ...(sizeSqm != null ? { sizeSqm } : {}),
      ...(monthlyRent != null ? { monthlyRent } : {}),
    }));
    await prisma.$transaction(async (tx) => {
      await tx.unit.createMany({ data: rows });
      const created = await tx.unit.findMany({
        where: { companyId, buildingId, unitNumber: { in: rows.map((r) => r.unitNumber) } },
        select: { id: true, companyId: true },
      });
      for (const unit of created) {
        await createRentalProfileForNewUnit(tx, unit, monthlyRent != null ? { monthlyRent } : {});
      }
    });
    return generated.length;
  }
}
