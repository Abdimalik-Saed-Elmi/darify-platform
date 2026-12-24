import { Request as ExpressRequest, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { assertTenantInCompany } from "@/utils/tenant-access";
import { denyIfManagerTenantDenied, tenantDocumentIdsInBuildings } from "@/utils/manager-scope";
import { syncTenantPerson } from "@/business/pm/person-links";
import { uploadFile, DocumentType } from "@/lib/digitalocean-spaces";
import {
  loadCompanyFileUrlIndex,
  redactUnsafeFileUrls,
} from "@/utils/tenant-identity-files";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

const getUploadedFiles = (req: Request): Express.Multer.File[] => {
  const rawFiles = req.files as
    | Express.Multer.File[]
    | { [fieldname: string]: Express.Multer.File[] }
    | undefined;
  if (!rawFiles) return [];
  if (Array.isArray(rawFiles)) return rawFiles;
  return Object.values(rawFiles).flat();
};

const parseDate = (value: unknown): Date | null => {
  if (!value) return null;
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d;
};

/** GET /tenants/:tenantId/documents */
export const listTenantDocuments = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { tenantId } = req.params;
    if (!tenantId) {
      return res.status(400).json({ success: false, error: "Tenant ID required" });
    }

    const tenant = await assertTenantInCompany(tenantId, companyId);
    if (!tenant) {
      return res.status(404).json({ success: false, error: "Tenant not found" });
    }
    // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;

    // A manager is given the tenant's own documents and those of his own Buildings; an administrator, all of them.
    const managedBuildingIds = req.managerScope?.buildingIds;
    const managed = managedBuildingIds && (await tenantDocumentIdsInBuildings(companyId, [tenantId], managedBuildingIds));

    const [documents, fileIndex] = await Promise.all([
      prisma.document.findMany({
        where: { companyId, tenantId, isDeleted: false, ...(managed && { id: { in: managed } }) },
        orderBy: { uploadedAt: "desc" },
      }),
      loadCompanyFileUrlIndex(companyId),
    ]);

    return res.status(200).json({
      success: true,
      data: redactUnsafeFileUrls(documents, tenantId, fileIndex.owners),
    });
  } catch (error) {
    logger.error("Error listing tenant documents:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list documents",
    });
  }
};

/** POST /tenants/:tenantId/documents */
export const uploadTenantDocument = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { tenantId } = req.params;
    if (!tenantId) {
      return res.status(400).json({ success: false, error: "Tenant ID required" });
    }

    const tenant = await assertTenantInCompany(tenantId, companyId);
    if (!tenant) {
      return res.status(404).json({ success: false, error: "Tenant not found" });
    }
    // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;

    const docFile = getUploadedFiles(req).find(
      (f) => f.fieldname === "file" || f.fieldname.startsWith("document_"),
    );
    if (!docFile) {
      return res.status(400).json({ success: false, error: "No document file uploaded" });
    }

    const actorId = req.user?.id;
    if (!actorId) {
      return res.status(401).json({
        success: false,
        error: "Authentication required",
      });
    }

    const docType = String(req.body.documentType || "OTHER");
    const docName = String(req.body.name || docFile.originalname);
    const docDescription = String(req.body.description || "");
    const isRequired = req.body.isRequired === "true" || req.body.isRequired === true;
    const expiryDate = parseDate(req.body.expiryDate);

    // Profile photos and ID scans must stay distinct: only PASSPORT_PHOTO updates photoUrl.
    const isPassportPhoto = docType.toUpperCase() === "PASSPORT_PHOTO";

    const uploadResult = await uploadFile(docFile, tenantId, docType as DocumentType, {
      name: docName,
      description: docDescription,
      uploadedBy: actorId,
      context: "tenant",
      companyId,
    });

    if (!uploadResult.success || !uploadResult.document) {
      return res.status(500).json({
        success: false,
        error: uploadResult.error || "Failed to upload document",
      });
    }

    const document = await prisma.document.create({
      data: {
        name: docName,
        fileName: docFile.originalname,
        description: docDescription,
        type: docType,
        url: uploadResult.document.fileUrl,
        fileSize: docFile.size,
        fileType: docFile.mimetype,
        status: "PENDING",
        isRequired,
        expiryDate: expiryDate ?? undefined,
        uploadedById: actorId,
        companyId,
        tenantId,
      },
    });

    if (isPassportPhoto) {
      await prisma.tenant.update({
        where: { id: tenantId },
        data: { photoUrl: uploadResult.document.fileUrl },
      });
      // Phase 0 step 5: the photo is an identity detail and lives on the Person too (ADR-026).
      await syncTenantPerson(prisma, tenantId);
    }

    await createAuditLog({
      action: "CREATE",
      entityType: "DOCUMENT",
      entityId: document.id,
      newData: document,
      description: `Uploaded tenant document for tenant ${tenantId}`,
      companyId,
      metadata: { module: "admin-tenants", tenantId },
    });

    return res.status(200).json({
      success: true,
      data: document,
      message: "Document uploaded successfully",
    });
  } catch (error) {
    logger.error("Error uploading tenant document:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to upload document",
    });
  }
};
