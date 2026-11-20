import { Request as ExpressRequest, Response } from "express";
import prisma from "@/lib/prisma";
import { unitExportWhere } from "@/areas/core/excel/unit.rows";
import {
  BUILDING_ADDRESS_ID_SELECT,
  rebuildBuildingAddressFields,
} from "@/areas/core/address/building-address-compat";
import type { Prisma } from "@prisma/client";
import { LeaseStatus } from "@prisma/client";
import {
  OCCUPANCY_LEASE_SELECT,
  deriveOccupancy,
  occupancyUnitWhere,
  unitStatusCache,
  withDerivedOccupancy,
} from "@/utils/occupancy";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  applyManagerBuildingId,
  denyIfManagerBuildingDenied,
  denyIfManagerUnitDenied,
  leaseUnitIdsOutsidePm,
  managerUnitIdsOutsidePm,
} from "@/utils/manager-scope";
import { companyUnitListQuerySchema } from "@/validation/admin/unit/UnitCompanyValidation";
import { bulkAssignUnitTypeSchema } from "@/validation/admin/unit-type/UnitTypeValidation";
import { createAuditLog } from "@/lib/audit-log-writer";
import { unitAttributesFromType } from "@/utils/unit-type-attrs";
import { uploadFile } from "@/lib/digitalocean-spaces";
import { browserUrlForUploadedImage } from "@/utils/uploaded-image-url";
// ----- brief 9 AC -----
import { signDocumentUrls } from "@/areas/core/document/document.service";
// ----- end brief 9 AC -----
import { tenantWithUserSelect } from "@/utils/tenant-payload";
import { getOutstandingBreakdownForLease } from "@/services/report/outstanding.service";

const unitFacilityInclude = {
  facility: {
    select: { id: true, name: true },
  },
  unitTypeCatalog: {
    select: {
      id: true,
      name: true,
      rooms: true,
      bathrooms: true,
      laundryRooms: true,
      kitchens: true,
      unitSizeSm: true,
      serviceChargeRate: true,
    },
  },
} satisfies Prisma.UnitInclude;

const currentLeaseSelect = {
  id: true,
  contractNumber: true,
  status: true,
  occupantType: true,
  startDate: true,
  endDate: true,
  rentAmount: true,
  securityDeposit: true,
  currency: true,
  paymentFrequency: true,
  billingPeriodMonths: true,
  tenants: {
    where: { isDeleted: false },
    select: {
      id: true,
      role: true,
      isActive: true,
      tenant: { select: tenantWithUserSelect },
    },
  },
} satisfies Prisma.LeaseSelect;

const unitDocumentsInclude = {
  documents: {
    where: { isDeleted: false },
    orderBy: { uploadedAt: "desc" as const },
    select: {
      id: true,
      name: true,
      fileName: true,
      type: true,
      url: true,
      fileSize: true,
      fileType: true,
      uploadedAt: true,
      // ----- brief 9 AC -----
      // Title evidence stays in this list (ADR-014: evidence about land and people stays visible
      // whatever Modules are switched off), but a private Document's URL is signed when read and
      // `visibility` is dropped before the response, so the list keeps its shape.
      visibility: true,
      // ----- end brief 9 AC -----
    },
  },
} satisfies Prisma.UnitInclude;

function getUploadedFiles(req: ExpressRequest): Express.Multer.File[] {
  if (Array.isArray(req.files)) return req.files;
  if (req.file) return [req.file];
  return [];
}

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

export const listCompanyUnits = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = companyUnitListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const {
      search,
      buildingId,
      floorNumber,
      status,
      occupancy,
      unitType,
      unitTypeId,
      forLeaseAssignment,
      includeUnitId,
      page = 1,
      limit = 50,
    } = parsed.data;
    const skip = (page - 1) * limit;

    if (buildingId) {
      const building = await prisma.building.findFirst({
        where: { id: buildingId, companyId, isDeleted: false },
        select: { id: true },
      });
      if (!building) {
        return res.status(404).json({
          success: false,
          error: "Building not found",
        });
      }
    }

    // A Unit is available for a new Lease exactly when it is vacant.
    const vacantForLease = occupancyUnitWhere("VACANT") as Prisma.UnitWhereInput;
    const occupancyFilter = occupancy ?? status;

    /*
     * ----- item Z, ticket 04 -----
     * The register and the units export share ONE filter (src/areas/core/excel/unit.rows.ts), so
     * "the export shows what the screen shows" is the same function rather than two that agree
     * today. What stays here is what is pm's and cannot move into core: the occupancy filter and the
     * lease form's picker, both of which read src/utils/occupancy.ts.
     */
    const where: Prisma.UnitWhereInput = {
      ...unitExportWhere(companyId, {
        ...(search ? { search } : {}),
        ...(floorNumber ? { floorNumber } : {}),
        ...(unitType ? { unitType } : {}),
        ...(unitTypeId ? { unitTypeId } : {}),
      }),
      ...(forLeaseAssignment
        ? includeUnitId
          ? { OR: [vacantForLease, { id: includeUnitId }] }
          : vacantForLease
        : occupancyFilter
          ? (occupancyUnitWhere(occupancyFilter) as Prisma.UnitWhereInput)
          : {}),
    };
    if (!applyManagerBuildingId(req, res, where, buildingId)) return;
    // Brief 17: in a Building with a Property Management period, a Unit with no role in force is not
    // in Property Management. A manager's list leaves it out; the lease form's picker leaves it out for
    // everyone. The administrator's Units register stays whole. No such Building: no clause.
    const outsidePm = (forLeaseAssignment ? await leaseUnitIdsOutsidePm(req, companyId) : await managerUnitIdsOutsidePm(req))
      .filter((id) => id !== includeUnitId);
    if (outsidePm.length) where.id = { notIn: outsidePm };

    const units = await prisma.unit.findMany({
      where,
      include: {
        building: {
          select: { id: true, name: true },
        },
        ...unitFacilityInclude,
        ...OCCUPANCY_LEASE_SELECT,
      },
      orderBy: [{ buildingId: "asc" }, { floorNumber: "asc" }, { unitNumber: "asc" }],
      skip,
      take: limit,
    });

    return res.status(200).json({
      success: true,
      data: units.map(withDerivedOccupancy),
    });
  } catch (error) {
    logger.error("Error listing company units:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list units",
    });
  }
};

/** Kernel split K-C6 (KERNEL-SPLIT-design.md section 3.4): core may not read platform's Company, so the
 * Company's currency comes from a lookup the route (a composition root) composes in. */
export type CompanyCurrencyLookup = (companyId: string) => Promise<string | undefined>;

export const makeGetCompanyUnitById =
  ({ companyCurrency }: { companyCurrency: CompanyCurrencyLookup }) =>
  async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { unitId } = req.params;
    if (!unitId) {
      return res.status(400).json({ success: false, error: "Unit ID required" });
    }
    if (await denyIfManagerUnitDenied(req, res, unitId)) return;

    const unit = await prisma.unit.findFirst({
      where: {
        id: unitId,
        companyId,
        isDeleted: false,
      },
      include: {
        building: {
          select: {
            id: true,
            name: true,
            address: true,
            city: true,
            country: true,
            floors: true,
            ...BUILDING_ADDRESS_ID_SELECT,
          },
        },
        ...unitFacilityInclude,
        ...unitDocumentsInclude,
        _count: {
          select: {
            ownerships: { where: { isDeleted: false } },
            maintenanceRequests: { where: { isDeleted: false } },
          },
        },
      },
    });

    if (!unit) {
      return res.status(404).json({ success: false, error: "Unit not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) return;
    // Address fields come from the Building's Address (ADR-029, ADR-018 shim).
    await rebuildBuildingAddressFields(prisma, [unit.building]);

    const [leases, companyCurrencyCode] = await Promise.all([
      prisma.lease.findMany({
        where: {
          unitId: unit.id,
          companyId,
          isDeleted: false,
        },
        orderBy: { startDate: "desc" },
        take: 8,
        select: currentLeaseSelect,
      }),
      companyCurrency(companyId),
    ]);

    const activeLease =
      leases.find((lease) => lease.status === LeaseStatus.ACTIVE) ?? null;
    // Occupancy comes only from the active Lease; a vacant Unit has none.
    const currentLease = activeLease;
    const occupancy = deriveOccupancy(activeLease);

    const occupancyTenants = (currentLease?.tenants ?? []).filter(
      (binding) => binding.isActive,
    );
    const tenantBindings =
      occupancyTenants.length > 0
        ? occupancyTenants
        : (currentLease?.tenants ?? []);
    const primaryBinding =
      tenantBindings.find((binding) => binding.role === "PRIMARY") ??
      tenantBindings[0] ??
      null;

    const outstanding = currentLease
      ? await getOutstandingBreakdownForLease(currentLease.id)
      : { rentOutstanding: 0, depositOutstanding: 0, total: 0 };

    return res.status(200).json({
      success: true,
      data: {
        ...unit,
        // ----- brief 9 AC -----
        documents: await signDocumentUrls(unit.documents, { keepVisibility: false }),
        // ----- end brief 9 AC -----
        status: unitStatusCache(occupancy),
        occupancy,
        currency: currentLease?.currency || companyCurrencyCode || "USD",
        currentLease,
        currentTenant: primaryBinding?.tenant ?? null,
        occupancyTenants: tenantBindings.map((binding) => ({
          role: binding.role,
          isActive: binding.isActive,
          tenant: binding.tenant,
        })),
        outstandingBalance: outstanding.total,
        rentOutstanding: outstanding.rentOutstanding,
        depositOutstanding: outstanding.depositOutstanding,
      },
    });
  } catch (error) {
    logger.error("Error fetching unit:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch unit",
    });
  }
};

/** POST /admin/units/bulk-assign-type */
export const bulkAssignUnitType = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = bulkAssignUnitTypeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { unitIds, unitTypeId } = parsed.data;

    const unitType = await prisma.unitType.findFirst({
      where: {
        id: unitTypeId,
        companyId,
        isDeleted: false,
        isActive: true,
      },
    });

    if (!unitType) {
      return res.status(404).json({
        success: false,
        error: "Unit type not found",
      });
    }

    const uniqueIds = [...new Set(unitIds)];
    const units = await prisma.unit.findMany({
      where: {
        id: { in: uniqueIds },
        companyId,
        isDeleted: false,
      },
      select: { id: true, unitNumber: true, buildingId: true },
    });

    if (units.length === 0) {
      return res.status(404).json({
        success: false,
        error: "No matching units found",
      });
    }

    if (units.length !== uniqueIds.length) {
      return res.status(400).json({
        success: false,
        error: "One or more units were not found in your company",
      });
    }

    for (const unit of units) {
      if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) return;
    }

    const attrs = unitAttributesFromType(unitType);

    const result = await prisma.unit.updateMany({
      where: {
        id: { in: uniqueIds },
        companyId,
        isDeleted: false,
      },
      data: {
        unitTypeId: unitType.id,
        ...attrs,
      },
    });

    await createAuditLog({
      action: "UPDATE",
      entityType: "UNIT",
      entityId: uniqueIds[0] ?? "",
      newData: {
        unitTypeId: unitType.id,
        unitTypeName: unitType.name,
        unitIds: uniqueIds,
        updatedCount: result.count,
        attrs,
      },
      description: `Bulk assigned unit type ${unitType.name} to ${result.count} unit(s)`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
    });

    return res.status(200).json({
      success: true,
      data: {
        updatedCount: result.count,
        unitTypeId: unitType.id,
        unitTypeName: unitType.name,
      },
      message: `Assigned ${unitType.name} to ${result.count} unit(s)`,
    });
  } catch (error) {
    logger.error("Error bulk assigning unit type:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to assign unit type",
    });
  }
};

export const uploadUnitImage = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { unitId } = req.params;
    if (!unitId) {
      return res.status(400).json({ success: false, error: "Unit ID required" });
    }
    if (await denyIfManagerUnitDenied(req, res, unitId)) return;

    const unit = await prisma.unit.findFirst({
      where: { id: unitId, companyId, isDeleted: false },
      include: { building: { select: { name: true } } },
    });
    if (!unit) {
      return res.status(404).json({ success: false, error: "Unit not found" });
    }

    const file = getUploadedFiles(req).find(
      (f) =>
        f.fieldname === "image" ||
        f.fieldname === "file" ||
        f.fieldname === "logo",
    );
    if (!file) {
      return res.status(400).json({ success: false, error: "No image file uploaded" });
    }

    if (file.size > 2 * 1024 * 1024) {
      return res.status(400).json({
        success: false,
        error: "Unit image must be 2MB or smaller",
      });
    }

    const uploadResult = await uploadFile(file, companyId, "LOGO", {
      name: `${unit.unitNumber} - Main`,
      description: `Main image for unit ${unit.unitNumber}`,
      uploadedBy: req.user?.id || "system",
      context: "company",
    });

    if (!uploadResult.success || !uploadResult.document) {
      return res.status(500).json({
        success: false,
        error: uploadResult.error || "Failed to upload unit image",
      });
    }

    // With no object store the stored link is fallback://, which no browser can load (brief 17).
    const coverUrl = browserUrlForUploadedImage(uploadResult.document.fileUrl, file);
    const actorId = req.user?.id;
    if (actorId) {
      await prisma.document.create({
        data: {
          name: `${unit.unitNumber} - Main`,
          fileName: file.originalname,
          description: `Main image for unit ${unit.unitNumber}`,
          type: "UNIT_COVER",
          url: coverUrl,
          fileSize: file.size,
          fileType: file.mimetype,
          status: "APPROVED",
          isRequired: false,
          uploadedById: actorId,
          companyId,
          buildingId: unit.buildingId,
          unitId,
        },
      });
    }

    await prisma.unit.update({
      where: { id: unitId },
      data: { imageUrl: coverUrl },
    });

    return res.status(200).json({
      success: true,
      url: coverUrl,
      message: "Unit image uploaded successfully",
    });
  } catch (error) {
    logger.error("Error uploading unit image:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to upload unit image",
    });
  }
};

export const uploadUnitGallery = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { unitId } = req.params;
    if (!unitId) {
      return res.status(400).json({ success: false, error: "Unit ID required" });
    }
    if (await denyIfManagerUnitDenied(req, res, unitId)) return;

    const unit = await prisma.unit.findFirst({
      where: { id: unitId, companyId, isDeleted: false },
    });
    if (!unit) {
      return res.status(404).json({ success: false, error: "Unit not found" });
    }

    const files = getUploadedFiles(req).filter(
      (f) =>
        f.fieldname === "gallery" ||
        f.fieldname === "file" ||
        f.fieldname.startsWith("gallery_") ||
        f.fieldname.startsWith("document_"),
    );

    if (files.length === 0) {
      return res.status(400).json({ success: false, error: "No gallery files uploaded" });
    }

    const actorId = req.user?.id;
    if (!actorId) {
      return res.status(401).json({
        success: false,
        error: "Authenticated user is required to upload gallery images",
      });
    }

    const maxGallerySize = 2 * 1024 * 1024;
    const tooLarge = files.find((f) => f.size > maxGallerySize);
    if (tooLarge) {
      return res.status(400).json({
        success: false,
        error: `Each gallery image must be 2MB or smaller (${tooLarge.originalname})`,
      });
    }

    const uploaded: Array<{ id: string; url: string; name: string }> = [];

    for (const file of files) {
      const uploadResult = await uploadFile(file, companyId, "OTHER", {
        name: `${unit.unitNumber} - Gallery`,
        description: `Gallery image for unit ${unit.unitNumber}`,
        uploadedBy: actorId,
        context: "company",
      });

      if (!uploadResult.success || !uploadResult.document) {
        return res.status(500).json({
          success: false,
          error: uploadResult.error || `Failed to upload ${file.originalname}`,
        });
      }

      const doc = await prisma.document.create({
        data: {
          name: `${unit.unitNumber} - Gallery`,
          fileName: file.originalname,
          description: `Gallery image for unit ${unit.unitNumber}`,
          type: "UNIT_GALLERY",
          url: browserUrlForUploadedImage(uploadResult.document.fileUrl, file),
          fileSize: file.size,
          fileType: file.mimetype,
          status: "APPROVED",
          isRequired: false,
          uploadedById: actorId,
          companyId,
          buildingId: unit.buildingId,
          unitId,
        },
        select: { id: true, url: true, name: true },
      });

      uploaded.push(doc);
    }

    return res.status(200).json({
      success: true,
      data: uploaded,
      message: `${uploaded.length} gallery image(s) uploaded successfully`,
    });
  } catch (error) {
    logger.error("Error uploading unit gallery:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to upload unit gallery",
    });
  }
};
