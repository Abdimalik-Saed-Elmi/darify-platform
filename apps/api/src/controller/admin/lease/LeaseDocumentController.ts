import { Request as ExpressRequest, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { assertLeaseInCompany } from "@/services/lease.service";
import { denyIfManagerBuildingDenied, documentIdsInBuildings } from "@/utils/manager-scope";
import { uploadFile, DocumentType } from "@/lib/digitalocean-spaces";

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

/** GET /leases/:leaseId/documents */
export const listLeaseDocuments = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { leaseId } = req.params;
    if (!leaseId) {
      return res.status(400).json({ success: false, error: "Lease ID required" });
    }

    const lease = await assertLeaseInCompany(leaseId, companyId);
    if (!lease) {
      return res.status(404).json({ success: false, error: "Lease not found" });
    }
    // SECURITY #26 (review round, 6 Dec 2026): a manager may not touch a lease outside his buildings.
    if (denyIfManagerBuildingDenied(req, res, lease.unit?.buildingId)) return;

    const managed = req.managerScope && (await documentIdsInBuildings({ companyId, leaseId }, req.managerScope.buildingIds));
    const documents = await prisma.document.findMany({
      where: { companyId, leaseId, isDeleted: false, ...(managed && { id: { in: managed } }) },
      orderBy: { uploadedAt: "desc" },
    });

    return res.status(200).json({ success: true, data: documents });
  } catch (error) {
    logger.error("Error listing lease documents:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list documents",
    });
  }
};

/** POST /leases/:leaseId/documents */
export const uploadLeaseDocument = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { leaseId } = req.params;
    if (!leaseId) {
      return res.status(400).json({ success: false, error: "Lease ID required" });
    }

    const lease = await assertLeaseInCompany(leaseId, companyId);
    if (!lease) {
      return res.status(404).json({ success: false, error: "Lease not found" });
    }
    // SECURITY #26 (review round, 6 Dec 2026): a manager may not touch a lease outside his buildings.
    if (denyIfManagerBuildingDenied(req, res, lease.unit?.buildingId)) return;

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

    const uploadResult = await uploadFile(docFile, leaseId, docType as DocumentType, {
      name: docName,
      description: docDescription,
      uploadedBy: actorId,
      context: "lease",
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
        leaseId,
      },
    });

    await createAuditLog({
      action: "CREATE",
      entityType: "DOCUMENT",
      entityId: document.id,
      newData: document,
      description: `Uploaded lease document for lease ${leaseId}`,
      companyId,
      metadata: { module: "admin-leases", leaseId },
    });

    return res.status(200).json({
      success: true,
      data: document,
      message: "Document uploaded successfully",
    });
  } catch (error) {
    logger.error("Error uploading lease document:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to upload document",
    });
  }
};
