import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import { getOrCreatePlatformIntegrationSettings } from "@/utils/platform-integration-settings";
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
  fetchHormuudToken,
  normalizeSmsPhone,
  sendHormuudSms,
} from "@/services/sms/hormuud.client";
import {
  disconnectWhatsAppScope,
  mergeWhatsAppWebState,
  platformRowToPayload,
  beginWhatsAppWebConnection,
  resolveWhatsAppConnectAfterError,
  buildWhatsAppHooks,
} from "@/services/integration/whatsapp-settings.helper";
import {
  sendWhatsAppWebMessage,
  sessionKeyFromScope,
} from "@/services/integration/whatsapp-web.service";
import { emailSettingsPutSchema, emailSettingsTestSchema } from "@/validation/admin/setting/EmailSettingsValidation";
import { reportRequestFault } from "@/lib/request-fault";
import { smsSettingsPutSchema, smsSettingsSendTestSchema, smsSettingsTestSchema } from "@/validation/admin/setting/SmsSettingsValidation";
import {
  whatsAppSettingsSendTestSchema,
  whatsAppWebEnabledSchema,
} from "@/validation/admin/setting/WhatsAppSettingsValidation";

function publicWebhookHint(secret: string | null | undefined) {
  const base =
    process.env.API_PUBLIC_URL?.replace(/\/$/, "") ||
    process.env.APP_URL?.replace(/\/$/, "") ||
    "";
  if (!base || !secret) return null;
  return `${base}/api/v1/webhooks/hormuud/dlr?token=${encodeURIComponent(secret)}`;
}

function publicPlatformEmailPayload(
  row: Awaited<ReturnType<typeof getOrCreatePlatformIntegrationSettings>>,
) {
  const hasApiKey = Boolean(row.resendApiKeyEncrypted);
  return {
    scope: "platform" as const,
    provider: "resend" as const,
    configured: Boolean(hasApiKey && row.fromEmail?.trim()),
    fromEmail: row.fromEmail,
    fromName: row.fromName,
    hasApiKey,
    emailLastVerifiedAt: row.emailLastVerifiedAt?.toISOString() ?? null,
    domainHint:
      "Verify your sending domain in the Resend dashboard before using a custom From address.",
  };
}

/** GET /global/settings/integrations/email */
export const getPlatformEmailSettings = async (_req: Request, res: Response) => {
  try {
    const row = await getOrCreatePlatformIntegrationSettings();
    return res.status(200).json({
      success: true,
      data: publicPlatformEmailPayload(row),
    });
  } catch (error) {
    console.error("getPlatformEmailSettings", error);
    return res.status(500).json({ success: false, error: "Failed to fetch email settings" });
  }
};

/** PUT /global/settings/integrations/email */
export const putPlatformEmailSettings = async (req: Request, res: Response) => {
  try {
    const parsed = emailSettingsPutSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const body = parsed.data;
    const existing = await getOrCreatePlatformIntegrationSettings();

    const update: Record<string, unknown> = {};
    if (body.fromName !== undefined) update.fromName = body.fromName || null;
    const from = body.fromEmail ?? body.emailAddress;
    if (from !== undefined) update.fromEmail = from || null;
    if (body.apiKey !== undefined && body.apiKey?.trim()) {
      if (!isIntegrationCryptoConfigured()) {
        return res.status(503).json({
          success: false,
          error: "SMS_CREDENTIALS_KEY is not configured for encrypting secrets.",
        });
      }
      update.resendApiKeyEncrypted = encryptIntegrationSecret(body.apiKey.trim());
    }

    if (!existing.resendApiKeyEncrypted && !body.apiKey?.trim()) {
      return res.status(400).json({ success: false, error: "Resend API key is required" });
    }

    const saved = await prisma.platformIntegrationSettings.update({
      where: { id: existing.id },
      data: update,
    });

    const apiKeyPlain =
      body.apiKey?.trim() ||
      (saved.resendApiKeyEncrypted
        ? decryptIntegrationSecret(saved.resendApiKeyEncrypted)
        : null);
    if (apiKeyPlain && saved.fromEmail?.trim()) {
      await verifyResendApiKey(apiKeyPlain);
      await prisma.platformIntegrationSettings.update({
        where: { id: saved.id },
        data: { emailLastVerifiedAt: new Date(), emailEnabled: true },
      });
    }

    const refreshed = await getOrCreatePlatformIntegrationSettings();
    return res.status(200).json({
      success: true,
      data: publicPlatformEmailPayload(refreshed),
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to save email settings";
    return res.status(400).json({ success: false, error: msg });
  }
};

/** POST /global/settings/integrations/email/test */
export const postPlatformEmailTest = async (req: Request, res: Response) => {
  try {
    const parsed = emailSettingsTestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const stored = await getOrCreatePlatformIntegrationSettings();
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
    } else if (stored.fromEmail && stored.resendApiKeyEncrypted) {
      cfg = buildResendConfig({
        apiKey: decryptIntegrationSecret(stored.resendApiKeyEncrypted),
        fromEmail: stored.fromEmail,
        fromName: stored.fromName,
      });
    }

    if (!cfg) {
      return res.status(400).json({
        success: false,
        error: "Complete platform Resend settings before sending a test email",
      });
    }

    const result = await sendResendTestMessage({
      config: cfg,
      to: body.to,
      subject: body.subject,
      message: body.message,
    });

    await prisma.platformIntegrationSettings.update({
      where: { id: stored.id },
      data: { emailLastVerifiedAt: new Date() },
    });

    return res.status(200).json({
      success: true,
      message: "Test email sent successfully",
      data: result,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to send test email";
    return res.status(400).json({ success: false, error: msg });
  }
};

/** GET /global/settings/integrations/sms */
export const getPlatformSmsSettings = async (_req: Request, res: Response) => {
  try {
    const row = await getOrCreatePlatformIntegrationSettings();
    return res.status(200).json({
      success: true,
      data: {
        scope: "platform",
        configured: Boolean(row.smsUsername && row.smsApiPasswordEncrypted),
        cryptoConfigured: isIntegrationCryptoConfigured(),
        username: row.smsUsername,
        senderId: row.smsSenderId,
        hasPassword: Boolean(row.smsApiPasswordEncrypted),
        lastVerifiedAt: row.smsLastVerifiedAt?.toISOString() ?? null,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: "Failed to fetch SMS settings" });
  }
};

/** PUT /global/settings/integrations/sms */
export const putPlatformSmsSettings = async (req: Request, res: Response) => {
  try {
    if (!isIntegrationCryptoConfigured()) {
      return res.status(503).json({
        success: false,
        error: "SMS_CREDENTIALS_KEY is not set on the server.",
      });
    }
    const parsed = smsSettingsPutSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const stored = await getOrCreatePlatformIntegrationSettings();
    const body = parsed.data;
    const username = body.username ?? stored.smsUsername;
    const senderId = body.senderId ?? stored.smsSenderId;
    if (!username?.trim() || !senderId?.trim()) {
      return res.status(400).json({ success: false, error: "username and senderId are required" });
    }
    let password = body.apiPassword;
    if (!password?.length) {
      if (!stored.smsApiPasswordEncrypted) {
        return res.status(400).json({ success: false, error: "apiPassword is required" });
      }
      password = decryptIntegrationSecret(stored.smsApiPasswordEncrypted);
    }
    await fetchHormuudToken(username.trim(), password);
    const saved = await prisma.platformIntegrationSettings.update({
      where: { id: stored.id },
      data: {
        smsUsername: username.trim(),
        smsSenderId: senderId.trim(),
        smsApiPasswordEncrypted: encryptIntegrationSecret(password),
        smsLastVerifiedAt: new Date(),
      },
    });
    return res.status(200).json({
      success: true,
      data: {
        scope: "platform",
        configured: true,
        username: saved.smsUsername,
        senderId: saved.smsSenderId,
        hasPassword: true,
        lastVerifiedAt: saved.smsLastVerifiedAt?.toISOString() ?? null,
      },
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to save SMS settings";
    return res.status(400).json({ success: false, error: msg });
  }
};

/** POST /global/settings/integrations/sms/test */
export const postPlatformSmsTest = async (req: Request, res: Response) => {
  try {
    const parsed = smsSettingsTestSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const stored = await getOrCreatePlatformIntegrationSettings();
    let username = parsed.data.username?.trim();
    let password = parsed.data.apiPassword;
    if (!username || !password) {
      if (!stored.smsApiPasswordEncrypted || !stored.smsUsername) {
        return res.status(400).json({ success: false, error: "Save SMS settings first" });
      }
      username = stored.smsUsername;
      password = decryptIntegrationSecret(stored.smsApiPasswordEncrypted);
    }
    const tokenResult = await fetchHormuudToken(username!, password!);
    return res.status(200).json({
      success: true,
      message: "Hormuud token issued successfully",
      data: { provider: "hormuud", expiresInSec: tokenResult.expiresInSec ?? null },
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "SMS test failed";
    return res.status(400).json({ success: false, error: msg });
  }
};

/** POST /global/settings/integrations/sms/send-test */
export const postPlatformSmsSendTest = async (req: Request, res: Response) => {
  try {
    const parsed = smsSettingsSendTestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const stored = await getOrCreatePlatformIntegrationSettings();
    if (!stored.smsUsername || !stored.smsApiPasswordEncrypted || !stored.smsSenderId) {
      return res.status(400).json({ success: false, error: "Save platform SMS settings first" });
    }
    const mobile = normalizeSmsPhone(parsed.data.toPhone);
    if (!mobile) return res.status(400).json({ success: false, error: "Invalid phone number" });
    await sendHormuudSms({
      username: stored.smsUsername,
      password: decryptIntegrationSecret(stored.smsApiPasswordEncrypted),
      mobile,
      message: parsed.data.message,
      senderid: stored.smsSenderId,
      refid: `platform-test-${Date.now()}`,
    });
    return res.status(200).json({
      success: true,
      message: "Test SMS submitted",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "SMS send test failed";
    return res.status(400).json({ success: false, error: msg });
  }
};

const platformScope = { type: "platform" as const };

/** GET /global/settings/integrations/whatsapp */
export const getPlatformWhatsAppSettings = async (_req: Request, res: Response) => {
  try {
    const row = await getOrCreatePlatformIntegrationSettings();
    const base = platformRowToPayload(row);
    const data = await mergeWhatsAppWebState(platformScope, base);
    return res.status(200).json({
      success: true,
      data: { scope: "platform", ...data },
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: "Failed to fetch WhatsApp settings" });
  }
};

/** PUT /global/settings/integrations/whatsapp */
export const putPlatformWhatsAppSettings = async (req: Request, res: Response) => {
  try {
    const parsed = whatsAppWebEnabledSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const stored = await getOrCreatePlatformIntegrationSettings();
    if (stored.whatsappWebStatus !== "ready") {
      return res.status(400).json({
        success: false,
        error: "Link WhatsApp Web with the QR code before enabling messaging.",
      });
    }
    const saved = await prisma.platformIntegrationSettings.update({
      where: { id: stored.id },
      data: { whatsappEnabled: parsed.data.enabled },
    });
    const base = platformRowToPayload(saved);
    const data = await mergeWhatsAppWebState(platformScope, base);
    return res.status(200).json({
      success: true,
      data: { scope: "platform", ...data },
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to update WhatsApp settings";
    return res.status(400).json({ success: false, error: msg });
  }
};

/** POST /global/settings/integrations/whatsapp/web/connect */
export const postPlatformWhatsAppWebConnect = async (_req: Request, res: Response) => {
  try {
    const { live, base, message } = await beginWhatsAppWebConnection(platformScope);

    return res.status(200).json({
      success: true,
      message,
      data: {
        scope: "platform",
        ...base,
        webStatus: live.webStatus,
        qrCode: live.qrCode,
        error: live.error,
        configured: live.webStatus === "ready",
      },
    });
  } catch (error) {
    // Phase 4: an await inside the catch. See the admin controller for the reasoning.
    let recovered: Awaited<ReturnType<typeof resolveWhatsAppConnectAfterError>> | null = null;
    try {
      recovered = await resolveWhatsAppConnectAfterError(platformScope);
    } catch (recoveryFault) {
      await reportRequestFault("POST /global/settings/whatsapp/web/connect (recovery after a failed connect)", recoveryFault);
    }
    if (recovered) {
      return res.status(200).json({
        success: true,
        message: recovered.message,
        data: {
          scope: "platform",
          ...recovered.base,
          webStatus: recovered.live.webStatus,
          qrCode: recovered.live.qrCode,
          error: recovered.live.error,
          configured: recovered.live.webStatus === "ready",
        },
      });
    }

    const msg = error instanceof Error ? error.message : "Failed to start WhatsApp Web session";
    return res.status(400).json({ success: false, error: msg });
  }
};

/** POST /global/settings/integrations/whatsapp/web/disconnect */
export const postPlatformWhatsAppWebDisconnect = async (_req: Request, res: Response) => {
  try {
    await disconnectWhatsAppScope(platformScope);
    return res.status(200).json({
      success: true,
      message: "WhatsApp Web disconnected",
      data: { scope: "platform", ...platformRowToPayload(await getOrCreatePlatformIntegrationSettings()) },
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to disconnect WhatsApp Web";
    return res.status(400).json({ success: false, error: msg });
  }
};

/** POST /global/settings/integrations/whatsapp/send-test */
export const postPlatformWhatsAppSendTest = async (req: Request, res: Response) => {
  try {
    const parsed = whatsAppSettingsSendTestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const stored = await getOrCreatePlatformIntegrationSettings();
    if (stored.whatsappWebStatus !== "ready") {
      return res.status(400).json({
        success: false,
        error: "WhatsApp Web is not connected. Link your device first.",
      });
    }
    const sessionKey = sessionKeyFromScope(platformScope);
    const hooks = buildWhatsAppHooks(platformScope);
    await sendWhatsAppWebMessage(
      sessionKey,
      parsed.data.toPhone,
      parsed.data.message,
      hooks,
    );
    return res.status(200).json({
      success: true,
      message: "Test WhatsApp message sent successfully",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "WhatsApp send test failed";
    return res.status(400).json({ success: false, error: msg });
  }
};
