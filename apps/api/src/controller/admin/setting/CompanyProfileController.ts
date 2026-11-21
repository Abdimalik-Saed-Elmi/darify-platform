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
 * WHAT A COLOUR IS, IN ONE SENTENCE - this side's copy.
 *
 * `sukaan-web` carries the same text as `HEX_COLOUR_SENTENCE` in lib/company-colours.ts, where the
 * settings screen reads it beside the field AND in its record notice; it was spelled three different
 * ways across the two repositories until 19 November 2026, when a reviewer counted them. The two
 * repositories share no package - the same reason the chrome recipe is written twice and held
 * together by a test rather than imported - so both sides assert this exact text and each test names
 * the other file. Change one and that side reddens: change both, or neither.
 */
const HEX_COLOUR_SENTENCE = "A color must be written as # and six characters, for example #1A2B3C.";

/**
 * A dashboard colour is `#rrggbb` AND NOTHING ELSE, on the one live writer of the pair.
 *
 * This was `z.string().trim().max(20)`: any twenty characters. So "red", "0e7490" and "#fff" were
 * all stored, and none of them can be painted - the dashboard reads the pair through one function
 * that accepts six hex digits and nothing else, so an unparseable value was stored, never shown,
 * and (until the screen was widened on 19 November 2026) never even NAMED: it read as "this company
 * has not chosen". "Unreadable is named; unparseable is invisible" was the state of it.
 *
 * SIX DIGITS, NOT THREE, deliberately: `#fff` is valid CSS and the dashboard still cannot paint it,
 * and a value that validates but cannot be shown is the fault this is closing, not a smaller version
 * of it. The message says the shape in the form a person types.
 *
 * (Noted, because the asymmetry was real: the dead `src/controller/settings/ThemeColors.Controller.ts`
 * deleted the same day DID check hex, so until this line the live writer was the weaker of the two.)
 */
const dashboardColour = z
  .string()
  .trim()
  .toLowerCase()
  // Either case is accepted and the value is stored lower-cased (the screen sends lower case; the
  // regex does not depend on whether zod applies toLowerCase before or after a check).
  .regex(/^#[0-9a-fA-F]{6}$/, HEX_COLOUR_SENTENCE);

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
  primaryColor: dashboardColour.nullable().optional(),
  secondaryColor: dashboardColour.nullable().optional(),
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

    return res.status(200).json({
      success: true,
      data: toPublicProfile(updated),
      message: "Company profile updated",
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
