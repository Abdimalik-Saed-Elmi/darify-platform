import { Request as ExpressRequest, Response } from "express";
import { z } from "zod";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { uploadFile } from "@/lib/digitalocean-spaces";
import { decodeStoredUrl } from "@/lib/sanitize";
import { withCacheBust } from "@/utils/cache-bust-url";
import {
  assertCompanyTimeZoneWritable,
  companyTimeZoneOptions,
  CompanyTimeZoneError,
  TIMEZONE_LOCKED,
  type CompanyTimeZonePorts,
} from "@/areas/platform/company-time-zone";
import { colourField, colourPairWarnings } from "@/areas/platform/company-colours";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

/**
 * A DASHBOARD COLOUR ENTERS THROUGH THE ONE DOOR: `colourField` in
 * src/areas/platform/company-colours.ts (the owner, 19 November 2026, 06:30, sections 2 and 4).
 *
 * This file used to carry its own copy of the rule - the sentence, the regex and the lower-casing -
 * and measured nothing, so the refusal of an unreadable colour lived on the settings screen alone
 * and a direct request stored what the screen would have refused. The sentence, the shape and the
 * measurement are now in that one file, and the two platform routes and the two PDF settings routes
 * go through it too: "one validator; a colour that enters anywhere passes the same door."
 *
 * What it was before that is still worth one line: `z.string().trim().max(20)`, any twenty
 * characters, so "red", "0e7490" and "#fff" were all stored and none of them could be painted.
 */
const profileColour = {
  primary: colourField("primary").nullable().optional(),
  secondary: colourField("secondary").nullable().optional(),
};

const profileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  phone: z.string().trim().min(5).max(40).optional(),
  email: z.string().trim().email().toLowerCase().optional(),
  country: z.string().trim().min(1).max(100).optional(),
  city: z.string().trim().min(1).max(100).optional(),
  address: z.string().trim().max(500).nullable().optional(),
  taxNumber: z.string().trim().max(100).nullable().optional(),
  registrationNumber: z.string().trim().max(100).nullable().optional(),
  currency: z.string().trim().min(3).max(10).optional(),
  timezone: z.string().trim().min(1).max(100).optional(),
  primaryColor: profileColour.primary,
  secondaryColor: profileColour.secondary,
});

const PROFILE_SELECT = {
  id: true,
  name: true,
  phone: true,
  email: true,
  country: true,
  city: true,
  address: true,
  taxNumber: true,
  registrationNumber: true,
  currency: true,
  timezone: true,
  domain: true,
  logo: true,
  primaryColor: true,
  secondaryColor: true,
  isActive: true,
  updatedAt: true,
} as const;

function getUploadedFiles(req: ExpressRequest): Express.Multer.File[] {
  const rawFiles = req.files as
    | Express.Multer.File[]
    | { [fieldname: string]: Express.Multer.File[] }
    | undefined;

  if (!rawFiles) return [];
  if (Array.isArray(rawFiles)) return rawFiles;
  return Object.values(rawFiles).flat();
}

function toPublicProfile<
  T extends { logo?: string | null; updatedAt?: Date },
>(company: T) {
  return {
    ...company,
    logo: withCacheBust(decodeStoredUrl(company.logo ?? null), company.updatedAt),
  };
}

/**
 * GET .../company-profile/timezones (and the platform's /company/timezones). Brief 15 A
 * (R10-R10(a)): the API serves the list the searchable select is fed with, so the browser's own
 * zone list can never disagree with what the API accepts. Somalia preselects Africa/Mogadishu.
 */
export const getCompanyTimeZoneOptions = async (_req: ExpressRequest, res: Response) => {
  return res.status(200).json({ success: true, data: companyTimeZoneOptions() });
};

/** GET /api/v1/admin/settings/company-profile */
export const getCompanyProfile = async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) {
      return res.status(400).json({
        success: false,
        error: "Company ID required",
        code: "NO_COMPANY",
      });
    }

    const company = await prisma.company.findFirst({
      where: { id: companyId, isDeleted: false },
      select: PROFILE_SELECT,
    });

    if (!company) {
      return res.status(404).json({
        success: false,
        error: "Company not found",
        code: "NOT_FOUND",
      });
    }

    return res.status(200).json({ success: true, data: toPublicProfile(company) });
  } catch (error) {
    logger.error("getCompanyProfile failed", error);
    return res.status(500).json({
      success: false,
      error: "Failed to load company profile",
    });
  }
};

/**
 * PUT /api/v1/admin/settings/company-profile. Brief 15 A: the time zone is one of the list, and
 * locked from the Company's first posting (R10-R9(a)); the guard is platform's
 * `assertCompanyTimeZoneWritable`, with the postings reader handed in by the composition root.
 */
export const makeUpdateCompanyProfile = (ports: CompanyTimeZonePorts) => async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) {
      return res.status(400).json({
        success: false,
        error: "Company ID required",
        code: "NO_COMPANY",
      });
    }

    const parsed = profileUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Validation failed",
        details: parsed.error.format(),
        code: "VALIDATION_ERROR",
      });
    }

    const existing = await prisma.company.findFirst({
      where: { id: companyId, isDeleted: false },
    });
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Company not found",
        code: "NOT_FOUND",
      });
    }

    try {
      await assertCompanyTimeZoneWritable(prisma, ports, { companyId, current: existing.timezone, next: parsed.data.timezone });
    } catch (zoneError) {
      if (!(zoneError instanceof CompanyTimeZoneError)) throw zoneError;
      return res.status(zoneError.code === TIMEZONE_LOCKED ? 409 : 400).json({
        success: false,
        error: zoneError.message,
        code: zoneError.code,
      });
    }

    if (parsed.data.email && parsed.data.email !== existing.email) {
      const taken = await prisma.company.findFirst({
        where: { email: parsed.data.email, id: { not: companyId } },
        select: { id: true },
      });
      if (taken) {
        return res.status(400).json({
          success: false,
          error: "This email is already used by another company",
          code: "EMAIL_TAKEN",
        });
      }
    }

    const updated = await prisma.company.update({
      where: { id: companyId },
      data: parsed.data,
      select: PROFILE_SELECT,
    });

    await createAuditLog({
      action: "UPDATE",
      entityType: "COMPANY",
      entityId: companyId,
      oldData: existing,
      newData: updated,
      description: `Updated company profile: ${updated.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { updatedFields: Object.keys(parsed.data) },
    });

    // A FAILED GRAPHIC CHECK IS REPORTED AND DOES NOT REFUSE: the accent too close to the sidebar to
    // pick out. The key is present only when there is something to say, so a save with nothing to
    // report answers exactly as it always has (ADR-018).
    const colourWarnings = colourPairWarnings(updated.primaryColor, updated.secondaryColor);

    return res.status(200).json({
      success: true,
      data: toPublicProfile(updated),
      message: "Company profile updated",
      ...(colourWarnings.length > 0 ? { colourWarnings } : {}),
    });
  } catch (error) {
    logger.error("updateCompanyProfile failed", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update company profile",
    });
  }
};

/** POST /api/v1/admin/settings/company-profile/logo */
export const uploadCompanyLogo = async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) {
      return res.status(400).json({
        success: false,
        error: "Company ID required",
        code: "NO_COMPANY",
      });
    }

    const existing = await prisma.company.findFirst({
      where: { id: companyId, isDeleted: false },
    });
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Company not found",
        code: "NOT_FOUND",
      });
    }

    const file = getUploadedFiles(req).find(
      (f) => f.fieldname === "logo" || f.fieldname === "file",
    );
    if (!file) {
      return res.status(400).json({
        success: false,
        error: "No logo file uploaded",
        code: "NO_FILE",
      });
    }

    if (file.size > 5 * 1024 * 1024) {
      return res.status(400).json({
        success: false,
        error: "Logo must be 5MB or smaller",
        code: "FILE_TOO_LARGE",
      });
    }

    const uploadResult = await uploadFile(file, companyId, "LOGO", {
      name: `${existing.name} - Logo`,
      description: `Logo for ${existing.name}`,
      uploadedBy: req.user?.id || "system",
      context: "company",
    });

    if (!uploadResult.success || !uploadResult.document) {
      return res.status(500).json({
        success: false,
        error: uploadResult.error || "Failed to upload logo",
      });
    }

    const logoUrl = decodeStoredUrl(uploadResult.document.fileUrl) ??
      uploadResult.document.fileUrl;

    const actorId = req.user?.id;
    if (actorId) {
      await prisma.document.create({
        data: {
          name: `${existing.name} - Logo`,
          fileName: file.originalname,
          description: `Logo for ${existing.name}`,
          type: "LOGO",
          url: logoUrl,
          fileSize: file.size,
          fileType: file.mimetype,
          status: "APPROVED",
          isRequired: false,
          uploadedById: actorId,
          companyId,
        },
      });
    }

    const updated = await prisma.company.update({
      where: { id: companyId },
      data: { logo: logoUrl },
      select: PROFILE_SELECT,
    });

    await createAuditLog({
      action: "UPDATE",
      entityType: "COMPANY",
      entityId: companyId,
      oldData: { logo: existing.logo },
      newData: { logo: updated.logo },
      description: `Updated company logo: ${updated.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { updatedFields: ["logo"] },
    });

    const profile = toPublicProfile(updated);

    return res.status(200).json({
      success: true,
      data: profile,
      url: profile.logo,
      message: "Logo uploaded successfully",
    });
  } catch (error) {
    logger.error("uploadCompanyLogo failed", error);
    return res.status(500).json({
      success: false,
      error: "Failed to upload company logo",
    });
  }
};
