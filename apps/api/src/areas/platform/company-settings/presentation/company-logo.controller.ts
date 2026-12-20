import { Controller, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { decodeStoredUrl } from "@/lib/sanitize";
import { withCacheBust } from "@/utils/cache-bust-url";
import logger from "@/utils/logger";
import { COMPANY_LOGO, type CompanyLogoPort } from "../application/company-settings-b";
import { COMPANY_LOGO_ROUTE } from "./company-settings.routes";

type Caller = Request & { user?: { id: string; email: string; role: string; companyId?: string; name?: string } };

/** The files of the form, in the order sent (companyDocumentsUpload is multer's any()). */
function uploadedFiles(req: Request): Express.Multer.File[] {
  const raw = req.files;
  if (!raw) return [];
  return Array.isArray(raw) ? raw : Object.values(raw).flat();
}

/**
 * THE COMPANY'S LOGO ON NESTJS (issue #233, P2-19), which CompanyProfileController.ts uploadCompanyLogo served on Express,
 * transcribed. The upload and file-content steps are the composition root's chain. The rest of /settings/company-profile
 * (the currency and the time zone) stays on Express until Phase 3.
 */
@Controller()
export class CompanyLogoController {
  constructor(@Inject(COMPANY_LOGO) private readonly logos: CompanyLogoPort) {}

  /** POST /settings/company-profile/logo: stores the file, then writes its Document, the Company's row and the audit row. */
  @Post(COMPANY_LOGO_ROUTE)
  async upload(@Req() req: Request, @Res() res: Response): Promise<void> {
    const user = (req as Caller).user;
    const refuse = (status: number, error: string, code?: string): void => {
      res.status(status).json({ success: false, error, ...(code ? { code } : {}) });
    };
    try {
      const companyId = user?.companyId;
      if (!companyId) return refuse(400, "Company ID required", "NO_COMPANY");

      const company = await this.logos.find(companyId);
      if (!company) return refuse(404, "Company not found", "NOT_FOUND");

      const file = uploadedFiles(req).find((f) => f.fieldname === "logo" || f.fieldname === "file");
      if (!file) return refuse(400, "No logo file uploaded", "NO_FILE");
      if (file.size > 5 * 1024 * 1024) return refuse(400, "Logo must be 5MB or smaller", "FILE_TOO_LARGE");

      const name = `${company.name} - Logo`;
      const description = `Logo for ${company.name}`;
      const stored = await this.logos.store(file, companyId, { name, description, uploadedBy: user.id || "system" });
      if (!stored.ok) return refuse(500, stored.error || "Failed to upload logo");

      if (user.id) await this.logos.recordDocument({ companyId, name, description, url: stored.url, file, uploadedById: user.id });
      const updated = await this.logos.setLogo(companyId, stored.url);
      await this.logos.audit(companyId, company.logo, updated, { userId: user.id, name: user.name, email: user.email, role: user.role, ipAddress: req.ip, userAgent: req.get("User-Agent") });

      const profile = { ...updated, logo: withCacheBust(decodeStoredUrl(updated.logo ?? null), updated.updatedAt) };
      res.status(200).json({ success: true, data: profile, url: profile.logo, message: "Logo uploaded successfully" });
    } catch (error) {
      logger.error("uploadCompanyLogo failed", error);
      refuse(500, "Failed to upload company logo");
    }
  }
}
