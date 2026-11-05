import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import crypto from "crypto";
import {
  encryptSmsSecret,
  decryptSmsSecret,
  isSmsCryptoConfigured,
} from "@/utils/sms-credentials-crypto";
import { fetchHormuudToken, normalizeSmsPhone, sendHormuudSms } from "@/services/sms/hormuud.client";
import { smsSettingsPutSchema, smsSettingsSendTestSchema, smsSettingsTestSchema } from "@/validation/admin/setting/SmsSettingsValidation";

const getCompanyIdOrRespond = (req: Request, res: Response): string | null => {
  const companyId = (req as { user?: { companyId?: string } }).user?.companyId;
  if (!companyId) {
    res.status(400).json({ success: false, error: "Company ID required" });
    return null;
  }
  return companyId;
};

function publicWebhookBase(): string {
  return (
    process.env.API_PUBLIC_URL?.replace(/\/$/, "") ||
    process.env.APP_URL?.replace(/\/$/, "") ||
    ""
  );
}

/**
 * GET /api/v1/admin/settings/sms
 */
export const getSmsSettings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const row = await prisma.companySmsSettings.findUnique({
      where: { companyId },
    });

    if (!row) {
      return res.status(200).json({
        success: true,
        data: {
          configured: false,
          cryptoConfigured: isSmsCryptoConfigured(),
          username: null,
          senderId: null,
          hasPassword: false,
          lastVerifiedAt: null,
          dlrWebhookSecret: null,
          dlrWebhookUrlHint: null,
        },
      });
    }

    const base = publicWebhookBase();
    const secret = row.dlrWebhookSecret || "";
    const dlrWebhookUrlHint =
      base && secret
        ? `${base}/api/v1/webhooks/hormuud/dlr?token=${encodeURIComponent(secret)}`
        : base
          ? `${base}/api/v1/webhooks/hormuud/dlr?token=<set_secret_in_portal>`
          : null;

    return res.status(200).json({
      success: true,
      data: {
        configured: true,
        cryptoConfigured: isSmsCryptoConfigured(),
        username: row.username,
        senderId: row.senderId,
        hasPassword: !!row.apiPasswordEncrypted,
        lastVerifiedAt: row.lastVerifiedAt?.toISOString() ?? null,
        dlrWebhookSecretSet: !!row.dlrWebhookSecret,
        dlrWebhookUrlHint,
      },
    });
  } catch (error) {
    console.error("getSmsSettings", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch SMS settings",
    });
  }
};

/**
 * PUT /api/v1/admin/settings/sms
 */
export const putSmsSettings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    if (!isSmsCryptoConfigured()) {
      return res.status(503).json({
        success: false,
        error:
          "SMS_CREDENTIALS_KEY is not set on the server; cannot store Hormuud credentials securely.",
      });
    }

    const parsed = smsSettingsPutSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const body = parsed.data;
    const existing = await prisma.companySmsSettings.findUnique({
      where: { companyId },
    });

    const username = body.username ?? existing?.username;
    const senderId = body.senderId ?? existing?.senderId;

    if (!username?.trim()) {
      return res.status(400).json({
        success: false,
        error: "username is required",
      });
    }
    if (!senderId?.trim()) {
      return res.status(400).json({
        success: false,
        error: "senderId is required",
      });
    }

    let passwordPlain: string | undefined;
    if (body.apiPassword !== undefined && body.apiPassword.length > 0) {
      passwordPlain = body.apiPassword;
    } else if (!existing?.apiPasswordEncrypted) {
      return res.status(400).json({
        success: false,
        error: "apiPassword is required for initial setup",
      });
    } else {
      passwordPlain = decryptSmsSecret(existing.apiPasswordEncrypted);
    }

    await fetchHormuudToken(username.trim(), passwordPlain);

    const encrypted = encryptSmsSecret(passwordPlain);

    let dlrSecret = existing?.dlrWebhookSecret ?? null;
    if (body.dlrWebhookSecret !== undefined) {
      if (body.dlrWebhookSecret === null || body.dlrWebhookSecret === "") {
        dlrSecret = null;
      } else {
        dlrSecret = body.dlrWebhookSecret.trim();
      }
    }
    if (!dlrSecret && !existing) {
      dlrSecret = crypto.randomBytes(24).toString("hex");
    }

    const lastVerifiedAt = new Date();

    const saved = existing
      ? await prisma.companySmsSettings.update({
          where: { companyId },
          data: {
            username: username.trim(),
            apiPasswordEncrypted: encrypted,
            senderId: senderId.trim(),
            dlrWebhookSecret: dlrSecret,
            lastVerifiedAt,
          },
        })
      : await prisma.companySmsSettings.create({
          data: {
            companyId,
            username: username.trim(),
            apiPasswordEncrypted: encrypted,
            senderId: senderId.trim(),
            dlrWebhookSecret: dlrSecret,
            lastVerifiedAt,
          },
        });

    const base = publicWebhookBase();
    const hintSecret = saved.dlrWebhookSecret || "";
    const dlrWebhookUrlHint =
      base && hintSecret
        ? `${base}/api/v1/webhooks/hormuud/dlr?token=${encodeURIComponent(hintSecret)}`
        : null;

    return res.status(200).json({
      success: true,
      data: {
        configured: true,
        username: saved.username,
        senderId: saved.senderId,
        hasPassword: true,
        lastVerifiedAt: saved.lastVerifiedAt?.toISOString() ?? null,
        dlrWebhookSecretSet: !!saved.dlrWebhookSecret,
        dlrWebhookUrlHint,
      },
    });
  } catch (error) {
    console.error("putSmsSettings", error);
    const msg =
      error instanceof Error ? error.message : "Failed to save SMS settings";
    return res.status(500).json({
      success: false,
      error: msg,
    });
  }
};

/**
 * POST /api/v1/admin/settings/sms/test
 */
export const postSmsSettingsTest = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = smsSettingsTestSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.companySmsSettings.findUnique({
      where: { companyId },
    });

    let username = parsed.data.username?.trim();
    let password = parsed.data.apiPassword;

    if (!username || !password) {
      if (!existing?.apiPasswordEncrypted || !isSmsCryptoConfigured()) {
        return res.status(400).json({
          success: false,
          error:
            "Provide username and apiPassword, or save credentials first with SMS_CREDENTIALS_KEY set.",
        });
      }
      username = existing.username;
      password = decryptSmsSecret(existing.apiPasswordEncrypted);
    }

    if (!username || !password) {
      return res.status(400).json({
        success: false,
        error: "username and apiPassword are required",
      });
    }

    const tokenResult = await fetchHormuudToken(username, password);

    return res.status(200).json({
      success: true,
      message: "Connection OK — Hormuud token issued successfully.",
      data: {
        provider: "hormuud",
        expiresInSec: tokenResult.expiresInSec ?? null,
      },
    });
  } catch (error) {
    console.error("postSmsSettingsTest", error);
    const msg =
      error instanceof Error ? error.message : "Hormuud connection failed";
    return res.status(400).json({
      success: false,
      error: msg,
    });
  }
};

/**
 * POST /api/v1/admin/settings/sms/send-test
 */
export const postSmsSettingsSendTest = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = smsSettingsSendTestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.companySmsSettings.findUnique({
      where: { companyId },
    });

    let username = parsed.data.username?.trim();
    let password = parsed.data.apiPassword;

    if (!username || !password) {
      if (!existing?.apiPasswordEncrypted || !isSmsCryptoConfigured()) {
        return res.status(400).json({
          success: false,
          error: "Save SMS credentials first or provide username and apiPassword.",
        });
      }
      username = existing.username;
      password = decryptSmsSecret(existing.apiPasswordEncrypted);
    }

    const mobile = normalizeSmsPhone(parsed.data.toPhone);
    if (!mobile) {
      return res.status(400).json({
        success: false,
        error: "Invalid phone number",
      });
    }

    const senderId = existing?.senderId;
    if (!senderId?.trim()) {
      return res.status(400).json({
        success: false,
        error: "Sender ID is required — save SMS settings first.",
      });
    }

    await sendHormuudSms({
      username: username!,
      password: password!,
      mobile,
      message: parsed.data.message,
      senderid: senderId.trim(),
      refid: `test-${Date.now()}`,
    });

    return res.status(200).json({
      success: true,
      message: "Test SMS submitted to Hormuud API",
    });
  } catch (error) {
    console.error("postSmsSettingsSendTest", error);
    const msg =
      error instanceof Error ? error.message : "Failed to send test SMS";
    return res.status(400).json({
      success: false,
      error: msg,
    });
  }
};
