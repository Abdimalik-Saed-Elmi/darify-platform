import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import { decodeStoredUrl } from "@/lib/sanitize";
import {
  clampPdfLogoPx,
  DEFAULT_PDF_LOGO_HEIGHT,
  DEFAULT_PDF_LOGO_WIDTH,
  buildPdfSettingsFromCompany,
  getCompanyPdfSettings,
  getOrCreateCompanyPdfSettings,
  resolveEffectivePdfContext,
} from "@/utils/pdf-settings";
import { enterColour } from "@/areas/platform/company-colours";

const getCompanyIdOrRespond = (req: Request, res: Response): string | null => {
  const companyId = (req as any).user?.companyId;
  if (!companyId) {
    res.status(400).json({ success: false, error: "Company ID required" });
    return null;
  }
  return companyId;
};

/** Whitelisted updatable fields on `CompanyPdfSettings`. */
const STRING_FIELDS = [
  "pdfBrandColor",
  "pdfAccentColor",
  "pdfHeaderLogoUrl",
  "pdfCompanyName",
  "pdfContactPhone",
  "pdfContactPhoneAlt",
  "pdfContactEmail",
  "pdfContactAddress",
  "pdfWebsite",
  "pdfTaxId",
  "pdfFooterText",
  "pdfBankDetails",
  "pdfSubtitle",
] as const;

const BOOLEAN_FIELDS = [
  "pdfShowLogo",
  "pdfShowQrCode",
  "pdfShowBankDetails",
  "pdfShowFooterContact",
  "pdfShowTaxId",
  "pdfShowWebsite",
  "pdfShowPaidStamp",
  "pdfShowSubtitle",
] as const;

const NUMBER_FIELDS = ["pdfLogoWidth", "pdfLogoHeight"] as const;

/** Which role each document colour is measured in: the brand as a primary, the accent as a secondary. */
const PDF_COLOUR_ROLES = [
  ["pdfBrandColor", "primary"],
  ["pdfAccentColor", "secondary"],
] as const;

function toPublicPdfSettings<T extends { pdfHeaderLogoUrl?: string | null }>(
  settings: T,
): T {
  return {
    ...settings,
    pdfHeaderLogoUrl: decodeStoredUrl(settings.pdfHeaderLogoUrl),
  };
}

/**
 * GET /api/v1/admin/settings/pdf
 * Returns `CompanyPdfSettings` for the form. When no row exists yet, returns
 * company-derived defaults without persisting until PUT.
 */
export const getPdfSettings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const [company, savedSettings, effective] = await Promise.all([
      prisma.company.findUnique({
        where: { id: companyId },
        select: {
          name: true,
          phone: true,
          email: true,
          address: true,
          domain: true,
          currency: true,
          logo: true,
          // primaryColor / secondaryColor are NOT selected (19 November 2026). They were, into a
          // company object that stopped reading them when the document colour boundary was closed -
          // harmless, and an invitation: the next person to want a brand colour here would have
          // found the dashboard pair already in scope. A document's colours come from
          // CompanyPdfSettings or the baseline. (The save below does measure contrast now - the owner,
          // 19 November 2026, 06:30 - but on the document's own pair, never on the dashboard's.)
          taxNumber: true,
          registrationNumber: true,
          updatedAt: true,
        },
      }),
      getCompanyPdfSettings(companyId),
      resolveEffectivePdfContext(companyId),
    ]);

    if (!company) {
      return res.status(404).json({
        success: false,
        error: "Company not found",
      });
    }

    const settings = savedSettings ?? buildPdfSettingsFromCompany(company);

    return res.status(200).json({
      success: true,
      data: {
        settings: toPublicPdfSettings(settings),
        effective,
        isPersisted: Boolean(savedSettings),
      },
    });
  } catch (error) {
    console.error("Error fetching PDF settings:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch PDF settings",
    });
  }
};

/**
 * PUT /api/v1/admin/settings/pdf
 * Updates whitelisted fields on `CompanyPdfSettings`.
 */
export const updatePdfSettings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const body = (req.body ?? {}) as Record<string, unknown>;
    const updateData: Record<string, string | boolean | number | null> = {};

    for (const key of STRING_FIELDS) {
      if (!(key in body)) continue;
      const raw = body[key];
      if (raw === null || raw === undefined || raw === "") {
        updateData[key] = null;
        continue;
      }
      if (typeof raw !== "string") {
        return res.status(400).json({
          success: false,
          error: `${key} must be a string`,
        });
      }
      const trimmed = raw.trim();
      if (key === "pdfSubtitle" && trimmed.length > 240) {
        return res.status(400).json({
          success: false,
          error: "pdfSubtitle must be 240 characters or fewer",
        });
      }
      updateData[key] =
        key === "pdfHeaderLogoUrl"
          ? decodeStoredUrl(trimmed)
          : trimmed;
    }

    for (const key of BOOLEAN_FIELDS) {
      if (!(key in body)) continue;
      const raw = body[key];
      if (typeof raw !== "boolean") {
        return res.status(400).json({
          success: false,
          error: `${key} must be a boolean`,
        });
      }
      updateData[key] = raw;
    }

    for (const key of NUMBER_FIELDS) {
      if (!(key in body)) continue;
      const fallback =
        key === "pdfLogoWidth"
          ? DEFAULT_PDF_LOGO_WIDTH
          : DEFAULT_PDF_LOGO_HEIGHT;
      const raw = body[key];
      const n = typeof raw === "number" ? raw : Number(raw);
      if (!Number.isFinite(n)) {
        return res.status(400).json({
          success: false,
          error: `${key} must be a number`,
        });
      }
      updateData[key] = clampPdfLogoPx(n, fallback);
    }

    // A DOCUMENT'S COLOURS ENTER THROUGH THE SAME DOOR AS THE DASHBOARD'S (the owner, 19 November 2026,
    // 06:30, section 4: "the pdf pair also passes the same contrast boundary as the dashboard pair").
    // The brand colour is measured as a primary and the accent as a secondary; six digits, stored
    // lower-cased, and refused by name when the text on it cannot be read. This was a loose shape check
    // with its own sentence, and it measured nothing - on the colour that prints the amount due.
    for (const [colorKey, role] of PDF_COLOUR_ROLES) {
      const v = updateData[colorKey];
      if (typeof v !== "string" || v.length === 0) continue;
      const entered = enterColour(role, v);
      if (!entered.ok) {
        return res.status(400).json({
          success: false,
          error: `${colorKey}: ${entered.refusals.join(" ")}`,
        });
      }
      updateData[colorKey] = entered.value;
    }

    await getOrCreateCompanyPdfSettings(companyId);

    const settings = await prisma.companyPdfSettings.update({
      where: { companyId },
      data: updateData,
    });

    const effective = await resolveEffectivePdfContext(companyId);

    return res.status(200).json({
      success: true,
      data: {
        settings: toPublicPdfSettings(settings),
        effective,
        isPersisted: true,
      },
    });
  } catch (error) {
    console.error("Error updating PDF settings:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update PDF settings",
    });
  }
};

/**
 * GET /api/v1/admin/settings/pdf/context
 * Lightweight endpoint that returns just the *effective* merged context for
 * use by the frontend PDF templates (cached, infrequently changing).
 */
export const getPdfContext = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const effective = await resolveEffectivePdfContext(companyId);

    return res.status(200).json({
      success: true,
      data: effective,
    });
  } catch (error) {
    console.error("Error fetching PDF context:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch PDF context",
    });
  }
};
