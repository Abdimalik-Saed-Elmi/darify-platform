import { Response } from "express";
import prisma from "@/lib/prisma";
import type { AuthRequest } from "@/middlewares/auth";
import { resolveUtilityContext } from "@/controller/utility/utility.helpers";
import {
  ensureUtilityIntegrationSettings,
  getUtilityIntegrationSettings,
} from "@/utils/utility-integration-settings";
import {
  clearUtilityEmailOverride,
  getParentCompanyEmailSettings,
  getUtilityIntegrationContext,
  utilityIntegrationMeta,
} from "@/services/utility/utility-integration-resolver";
import {
  decryptIntegrationSecret,
  encryptIntegrationSecret,
  isIntegrationCryptoConfigured,
} from "@/utils/integration-credentials-crypto";
import {
  buildResendConfig,
  sendResendTestMessage,
  verifyResendApiKey,
  type ResendConfig,
} from "@/services/integration/resend.service";
import {
  emailSettingsPutSchema,
  emailSettingsTestSchema,
} from "@/validation/admin/setting/EmailSettingsValidation";
import { z } from "zod";

const utilityEmailPutSchema = emailSettingsPutSchema.extend({
  useCompanyDefaults: z.boolean().optional(),
});

function publicEmailPayload(settings: {
  id: string;
  fromName: string | null;
  emailAddress: string | null;
  resendApiKeyEncrypted: string | null;
  emailLastVerifiedAt: Date | null;
}) {
  const fromEmail = settings.emailAddress;
  const hasApiKey = Boolean(settings.resendApiKeyEncrypted);
  return {
    id: settings.id,
    provider: "resend" as const,
    configured: Boolean(hasApiKey && fromEmail?.trim()),
    fromEmail,
    fromName: settings.fromName,
    hasApiKey,
    emailLastVerifiedAt: settings.emailLastVerifiedAt?.toISOString() ?? null,
    domainHint:
      "Verify your sending domain in the Resend dashboard before using a custom From address.",
  };
}

function resolveResendFromRow(
  settings: {
    emailAddress: string | null;
    fromName: string | null;
    resendApiKeyEncrypted: string | null;
  },
  apiKeyOverride?: string | null,
): ResendConfig | null {
  const fromEmail = settings.emailAddress?.trim();
  const apiKey =
    apiKeyOverride?.trim() ||
    (settings.resendApiKeyEncrypted
      ? decryptIntegrationSecret(settings.resendApiKeyEncrypted)
      : null);
  if (!apiKey || !fromEmail) return null;
  return buildResendConfig({
    apiKey,
    fromEmail,
    fromName: settings.fromName,
  });
}

/** GET /api/v1/utility/settings/email */
export const getUtilityEmailSettings = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const integrationCtx = await getUtilityIntegrationContext(ctx.utilityCompanyId);
    if (!integrationCtx) {
      return res.status(404).json({ success: false, error: "Service provider not found" });
    }

    const utilityRow = await getUtilityIntegrationSettings(ctx.utilityCompanyId);
    const companySettings = await getParentCompanyEmailSettings(
      integrationCtx.parentCompanyId,
    );
    const effective = integrationCtx.isOwnCompanyUtility
      ? utilityRow ?? companySettings
      : utilityRow;
    const meta = utilityIntegrationMeta(integrationCtx, Boolean(utilityRow));
    const payloadSource =
      effective ??
      (integrationCtx.isOwnCompanyUtility
        ? companySettings
        : {
            id: "pending",
            fromName: null,
            emailAddress: null,
            resendApiKeyEncrypted: null,
            emailLastVerifiedAt: null,
          });

    return res.status(200).json({
      success: true,
      data: {
        ...publicEmailPayload(payloadSource),
        ...meta,
        readOnly: meta.useCompanyDefaults,
      },
    });
  } catch (error) {
    console.error("getUtilityEmailSettings", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch email settings",
    });
  }
};

/** PUT /api/v1/utility/settings/email */
export const putUtilityEmailSettings = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const integrationCtx = await getUtilityIntegrationContext(ctx.utilityCompanyId);
    if (!integrationCtx) {
      return res.status(404).json({ success: false, error: "Service provider not found" });
    }

    const parsed = utilityEmailPutSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    if (parsed.data.useCompanyDefaults === true) {
      if (!integrationCtx.isOwnCompanyUtility) {
        return res.status(400).json({
          success: false,
          error:
            "This service manages its own integrations and cannot revert to property company defaults",
        });
      }
      await clearUtilityEmailOverride(ctx.utilityCompanyId);
      const companySettings = await getParentCompanyEmailSettings(
        integrationCtx.parentCompanyId,
      );
      const meta = utilityIntegrationMeta(integrationCtx, false);
      return res.status(200).json({
        success: true,
        data: {
          ...publicEmailPayload(companySettings),
          ...meta,
          readOnly: true,
        },
        message: "Reverted to property company email settings",
      });
    }

    const existing = await getUtilityIntegrationSettings(ctx.utilityCompanyId);
    const body = parsed.data;

    const updateData: Record<string, unknown> = {};
    if (body.fromName !== undefined) updateData.fromName = body.fromName || null;

    const from =
      body.fromEmail !== undefined
        ? body.fromEmail
        : body.emailAddress !== undefined
          ? body.emailAddress
          : undefined;
    if (from !== undefined) updateData.emailAddress = from || null;

    if (body.apiKey !== undefined && body.apiKey?.trim()) {
      if (!isIntegrationCryptoConfigured()) {
        return res.status(503).json({
          success: false,
          error: "SMS_CREDENTIALS_KEY is not configured for encrypting secrets.",
        });
      }
      updateData.resendApiKeyEncrypted = encryptIntegrationSecret(body.apiKey.trim());
    }

    let settings = existing;
    if (settings) {
      settings = await prisma.utilityCompanyIntegrationSettings.update({
        where: { utilityCompanyId: ctx.utilityCompanyId },
        data: updateData,
      });
    } else {
      settings = await ensureUtilityIntegrationSettings(ctx.utilityCompanyId);
      if (Object.keys(updateData).length) {
        settings = await prisma.utilityCompanyIntegrationSettings.update({
          where: { utilityCompanyId: ctx.utilityCompanyId },
          data: updateData,
        });
      }
    }

    const apiKeyPlain =
      body.apiKey?.trim() ||
      (settings.resendApiKeyEncrypted
        ? decryptIntegrationSecret(settings.resendApiKeyEncrypted)
        : null);
    const fromEmail = settings.emailAddress?.trim();

    if (apiKeyPlain && fromEmail) {
      try {
        await verifyResendApiKey(apiKeyPlain);
        settings = await prisma.utilityCompanyIntegrationSettings.update({
          where: { utilityCompanyId: ctx.utilityCompanyId },
          data: { emailLastVerifiedAt: new Date() },
        });
      } catch (verifyErr) {
        const msg =
          verifyErr instanceof Error ? verifyErr.message : "Resend API key verification failed";
        return res.status(400).json({ success: false, error: msg });
      }
    } else if (!existing?.resendApiKeyEncrypted && !body.apiKey?.trim()) {
      return res.status(400).json({
        success: false,
        error: "Resend API key is required for custom service email settings",
      });
    }

    const meta = utilityIntegrationMeta(integrationCtx, true);
    return res.status(200).json({
      success: true,
      data: {
        ...publicEmailPayload(settings),
        ...meta,
        readOnly: false,
      },
    });
  } catch (error) {
    console.error("putUtilityEmailSettings", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update email settings",
    });
  }
};

/** POST /api/v1/utility/settings/email/test */
export const postUtilityEmailSettingsTest = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const integrationCtx = await getUtilityIntegrationContext(ctx.utilityCompanyId);
    if (!integrationCtx) {
      return res.status(404).json({ success: false, error: "Service provider not found" });
    }

    const parsed = emailSettingsTestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const utilityRow = await getUtilityIntegrationSettings(ctx.utilityCompanyId);
    const companySettings = await getParentCompanyEmailSettings(
      integrationCtx.parentCompanyId,
    );
    const stored = utilityRow ?? companySettings;
    const body = parsed.data;

    let cfg: ResendConfig | null = null;
    if (body.fromEmail && (body.apiKey || stored.resendApiKeyEncrypted)) {
      cfg = resolveResendFromRow(stored, body.apiKey);
    } else {
      cfg = resolveResendFromRow(stored);
    }

    if (!cfg) {
      return res.status(400).json({
        success: false,
        error: "Complete Resend settings (API key + from email) before sending a test email",
      });
    }

    const result = await sendResendTestMessage({
      config: cfg,
      to: body.to,
      subject: body.subject,
      message: body.message,
    });

    if (utilityRow) {
      await prisma.utilityCompanyIntegrationSettings.update({
        where: { utilityCompanyId: ctx.utilityCompanyId },
        data: { emailLastVerifiedAt: new Date() },
      });
    }

    return res.status(200).json({
      success: true,
      message: "Test email sent successfully",
      data: result,
    });
  } catch (error) {
    console.error("postUtilityEmailSettingsTest", error);
    const msg =
      error instanceof Error ? error.message : "Failed to send test email";
    return res.status(400).json({
      success: false,
      error: msg,
    });
  }
};
