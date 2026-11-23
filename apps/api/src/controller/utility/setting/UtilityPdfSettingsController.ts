import { Response } from "express";
import prisma from "@/lib/prisma";
import { decodeStoredUrl } from "@/lib/sanitize";
import type { AuthRequest } from "@/middlewares/auth";
import { resolveUtilityContext } from "@/controller/utility/utility.helpers";
import {
  clampPdfLogoPx,
  DEFAULT_PDF_LOGO_HEIGHT,
  DEFAULT_PDF_LOGO_WIDTH,
  getOrCreateUtilityPdfSettings,
  getUtilityPdfSettingsFormPayload,
  resolveEffectiveUtilityPdfContext,
} from "@/utils/pdf-settings";
import { enterColour } from "@/areas/platform/company-colours";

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

/** GET /api/v1/utility/settings/pdf */
export const getUtilityPdfSettings = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const payload = await getUtilityPdfSettingsFormPayload(ctx.utilityCompanyId);

    return res.status(200).json({
      success: true,
      data: {
        settings: toPublicPdfSettings(payload.settings),
        effective: payload.effective,
        isPersisted: payload.isPersisted,
        isOwnCompanyUtility: payload.isOwnCompanyUtility,
        usesParentDefaults: payload.usesParentDefaults,
      },
    });
  } catch (error) {
    console.error("getUtilityPdfSettings", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch PDF settings",
    });
  }
};

/** PUT /api/v1/utility/settings/pdf */
export const putUtilityPdfSettings = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const utility = await prisma.utilityCompany.findFirst({
      where: { id: ctx.utilityCompanyId, isDeleted: false },
      select: { isOwnCompanyUtility: true, parentCompanyId: true },
    });

    if (!utility) {
      return res.status(404).json({
        success: false,
        error: "Service provider not found",
      });
    }

    if (utility.isOwnCompanyUtility) {
      return res.status(400).json({
        success: false,
        error:
          "PDF branding inherits from your property company. Uncheck \"Own service (our company)\" in admin settings to customize PDF branding here.",
      });
    }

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
        key === "pdfHeaderLogoUrl" ? decodeStoredUrl(trimmed) : trimmed;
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

    await getOrCreateUtilityPdfSettings(ctx.utilityCompanyId);

    const settings = await prisma.utilityCompanyPdfSettings.update({
      where: { utilityCompanyId: ctx.utilityCompanyId },
      data: updateData,
    });

    const effective = await resolveEffectiveUtilityPdfContext(ctx.utilityCompanyId);

    return res.status(200).json({
      success: true,
      data: {
        settings: toPublicPdfSettings(settings),
        effective,
        isPersisted: true,
        isOwnCompanyUtility: false,
        usesParentDefaults: false,
      },
    });
  } catch (error) {
    console.error("putUtilityPdfSettings", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update PDF settings",
    });
  }
};

/** GET /api/v1/utility/settings/pdf/context */
export const getUtilityPdfContext = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const effective = await resolveEffectiveUtilityPdfContext(ctx.utilityCompanyId);

    return res.status(200).json({
      success: true,
      data: effective,
    });
  } catch (error) {
    console.error("getUtilityPdfContext", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch PDF context",
    });
  }
};
