import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import { getOrCreateCompanySettings } from "@/utils/company-settings";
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

const getCompanyIdOrRespond = (req: Request, res: Response): string | null => {
  const companyId = (req as { user?: { companyId?: string } }).user?.companyId;
  if (!companyId) {
    res.status(400).json({ success: false, error: "Company ID required" });
    return null;
  }
  return companyId;
};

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

function resolveResendFromCompany(
  settings: Awaited<ReturnType<typeof getOrCreateCompanySettings>>,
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

/** GET /api/v1/admin/settings/email */
export const getSettings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const settings = await getOrCreateCompanySettings(companyId);
    return res.status(200).json({
      success: true,
      data: publicEmailPayload(settings),
    });
  } catch (error) {
    console.error("Error fetching email settings:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch email settings",
    });
  }
};

/** PUT /api/v1/admin/settings/email */
export const updateSettings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = emailSettingsPutSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await getOrCreateCompanySettings(companyId);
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

    const settings = await prisma.companySettings.update({
      where: { companyId },
      data: updateData,
    });

    const apiKeyPlain =
      body.apiKey?.trim() ||
      (settings.resendApiKeyEncrypted
        ? decryptIntegrationSecret(settings.resendApiKeyEncrypted)
        : null);
    const fromEmail = settings.emailAddress?.trim();

    if (apiKeyPlain && fromEmail) {
      try {
        await verifyResendApiKey(apiKeyPlain);
        await prisma.companySettings.update({
          where: { companyId },
          data: { emailLastVerifiedAt: new Date() },
        });
      } catch (verifyErr) {
        const msg =
          verifyErr instanceof Error ? verifyErr.message : "Resend API key verification failed";
        return res.status(400).json({ success: false, error: msg });
      }
    } else if (!existing.resendApiKeyEncrypted && !body.apiKey?.trim()) {
      return res.status(400).json({
        success: false,
        error: "Resend API key is required",
      });
    }

    const refreshed = await getOrCreateCompanySettings(companyId);
    return res.status(200).json({
      success: true,
      data: publicEmailPayload(refreshed),
    });
  } catch (error) {
    console.error("Error updating email settings:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update email settings",
    });
  }
};

/** POST /api/v1/admin/settings/email/test */
export const testEmail = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = emailSettingsTestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const stored = await getOrCreateCompanySettings(companyId);
    const body = parsed.data;

    let cfg: ResendConfig | null = null;
    if (body.fromEmail && (body.apiKey || stored.resendApiKeyEncrypted)) {
      const apiKey =
        body.apiKey?.trim() ||
        (stored.resendApiKeyEncrypted
          ? decryptIntegrationSecret(stored.resendApiKeyEncrypted)
          : null);
      if (apiKey) {
        cfg = buildResendConfig({
          apiKey,
          fromEmail: body.fromEmail,
          fromName: body.fromName ?? stored.fromName,
        });
      }
    } else {
      cfg = resolveResendFromCompany(stored);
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

    await prisma.companySettings.update({
      where: { companyId },
      data: { emailLastVerifiedAt: new Date() },
    });

    return res.status(200).json({
      success: true,
      message: "Test email sent successfully",
      data: result,
    });
  } catch (error) {
    console.error("Error testing email settings:", error);
    const msg =
      error instanceof Error ? error.message : "Failed to send test email";
    return res.status(400).json({
      success: false,
      error: msg,
    });
  }
};
