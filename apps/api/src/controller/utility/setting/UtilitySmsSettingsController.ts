import { Response } from "express";
import prisma from "@/lib/prisma";
import { withAddedCompanyIdFrom } from "@/lib/added-company-id";
import crypto from "crypto";
import type { AuthRequest } from "@/middlewares/auth";
import { resolveUtilityContext } from "@/controller/utility/utility.helpers";
import {
  clearUtilitySmsOverride,
  getUtilityIntegrationContext,
  utilityIntegrationMeta,
} from "@/services/utility/utility-integration-resolver";
import {
  encryptSmsSecret,
  decryptSmsSecret,
  isSmsCryptoConfigured,
} from "@/utils/sms-credentials-crypto";
import { fetchHormuudToken, normalizeSmsPhone, sendHormuudSms } from "@/services/sms/hormuud.client";
import {
  smsSettingsPutSchema,
  smsSettingsSendTestSchema,
  smsSettingsTestSchema,
} from "@/validation/admin/setting/SmsSettingsValidation";
import { z } from "zod";

const utilitySmsPutSchema = smsSettingsPutSchema.extend({
  useCompanyDefaults: z.boolean().optional(),
});

function publicWebhookBase(): string {
  return (
    process.env.API_PUBLIC_URL?.replace(/\/$/, "") ||
    process.env.APP_URL?.replace(/\/$/, "") ||
    ""
  );
}

function publicSmsPayload(
  row: {
    username: string;
    senderId: string;
    apiPasswordEncrypted: string;
    lastVerifiedAt: Date | null;
    dlrWebhookSecret: string | null;
  } | null,
) {
  const base = publicWebhookBase();
  const secret = row?.dlrWebhookSecret || "";
  const dlrWebhookUrlHint =
    row && base && secret
      ? `${base}/api/v1/webhooks/hormuud/dlr?token=${encodeURIComponent(secret)}`
      : base
        ? `${base}/api/v1/webhooks/hormuud/dlr?token=<set_secret_in_portal>`
        : null;

  if (!row) {
    return {
      configured: false,
      cryptoConfigured: isSmsCryptoConfigured(),
      username: null,
      senderId: null,
      hasPassword: false,
      lastVerifiedAt: null,
      dlrWebhookSecretSet: false,
      dlrWebhookUrlHint: null,
    };
  }

  return {
    configured: true,
    cryptoConfigured: isSmsCryptoConfigured(),
    username: row.username,
    senderId: row.senderId,
    hasPassword: !!row.apiPasswordEncrypted,
    lastVerifiedAt: row.lastVerifiedAt?.toISOString() ?? null,
    dlrWebhookSecretSet: !!row.dlrWebhookSecret,
    dlrWebhookUrlHint,
  };
}

/** GET /api/v1/utility/settings/sms */
export const getUtilitySmsSettings = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const integrationCtx = await getUtilityIntegrationContext(ctx.utilityCompanyId);
    if (!integrationCtx) {
      return res.status(404).json({ success: false, error: "Service provider not found" });
    }

    const utilityRow = await prisma.utilityCompanySmsSettings.findUnique({
      where: { utilityCompanyId: ctx.utilityCompanyId },
    });
    const companyRow = await prisma.companySmsSettings.findUnique({
      where: { companyId: integrationCtx.parentCompanyId },
    });

    const effective = integrationCtx.isOwnCompanyUtility
      ? utilityRow ?? companyRow
      : utilityRow;
    const meta = utilityIntegrationMeta(integrationCtx, Boolean(utilityRow));

    return res.status(200).json({
      success: true,
      data: {
        ...publicSmsPayload(effective),
        ...meta,
        readOnly: meta.useCompanyDefaults,
      },
    });
  } catch (error) {
    console.error("getUtilitySmsSettings", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch SMS settings",
    });
  }
};

/** PUT /api/v1/utility/settings/sms */
export const putUtilitySmsSettings = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const integrationCtx = await getUtilityIntegrationContext(ctx.utilityCompanyId);
    if (!integrationCtx) {
      return res.status(404).json({ success: false, error: "Service provider not found" });
    }

    if (!isSmsCryptoConfigured()) {
      return res.status(503).json({
        success: false,
        error:
          "SMS_CREDENTIALS_KEY is not set on the server; cannot store Hormuud credentials securely.",
      });
    }

    const parsed = utilitySmsPutSchema.safeParse(req.body);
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
      await clearUtilitySmsOverride(ctx.utilityCompanyId);
      const companyRow = await prisma.companySmsSettings.findUnique({
        where: { companyId: integrationCtx.parentCompanyId },
      });
      const meta = utilityIntegrationMeta(integrationCtx, false);
      return res.status(200).json({
        success: true,
        data: {
          ...publicSmsPayload(companyRow),
          ...meta,
          readOnly: true,
        },
        message: "Reverted to property company SMS settings",
      });
    }

    const body = parsed.data;
    const existing = await prisma.utilityCompanySmsSettings.findUnique({
      where: { utilityCompanyId: ctx.utilityCompanyId },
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
      ? await prisma.utilityCompanySmsSettings.update({
          where: { utilityCompanyId: ctx.utilityCompanyId },
          data: {
            username: username.trim(),
            apiPasswordEncrypted: encrypted,
            senderId: senderId.trim(),
            dlrWebhookSecret: dlrSecret,
            lastVerifiedAt,
          },
        })
      : await prisma.utilityCompanySmsSettings.create({
          // ADR-054: on PostgreSQL the row names its Company, the Utility Company's parent.
          data: await withAddedCompanyIdFrom(
            {
              utilityCompanyId: ctx.utilityCompanyId,
              username: username.trim(),
              apiPasswordEncrypted: encrypted,
              senderId: senderId.trim(),
              dlrWebhookSecret: dlrSecret,
              lastVerifiedAt,
            },
            () =>
            prisma.utilityCompany
              .findUniqueOrThrow({ where: { id: ctx.utilityCompanyId }, select: { parentCompanyId: true } })
              .then((u) => u.parentCompanyId),
          ),
        });

    const meta = utilityIntegrationMeta(integrationCtx, true);
    return res.status(200).json({
      success: true,
      data: {
        ...publicSmsPayload(saved),
        ...meta,
        readOnly: false,
      },
    });
  } catch (error) {
    console.error("putUtilitySmsSettings", error);
    const msg =
      error instanceof Error ? error.message : "Failed to save SMS settings";
    return res.status(500).json({
      success: false,
      error: msg,
    });
  }
};

async function resolveEffectiveSmsAuth(
  utilityCompanyId: string,
  parentCompanyId: string,
  body?: { username?: string; apiPassword?: string },
) {
  const utilityRow = await prisma.utilityCompanySmsSettings.findUnique({
    where: { utilityCompanyId },
  });

  let username = body?.username?.trim();
  let password = body?.apiPassword;

  if (utilityRow) {
    if (!username || !password) {
      if (!utilityRow.apiPasswordEncrypted || !isSmsCryptoConfigured()) {
        return null;
      }
      username = utilityRow.username;
      password = decryptSmsSecret(utilityRow.apiPasswordEncrypted);
    }
    return {
      username: username!,
      password: password!,
      senderId: utilityRow.senderId,
    };
  }

  const companyRow = await prisma.companySmsSettings.findUnique({
    where: { companyId: parentCompanyId },
  });
  if (!companyRow?.apiPasswordEncrypted) return null;

  if (!username || !password) {
    username = companyRow.username;
    password = decryptSmsSecret(companyRow.apiPasswordEncrypted);
  }

  return {
    username: username!,
    password: password!,
    senderId: companyRow.senderId,
  };
}

/** POST /api/v1/utility/settings/sms/test */
export const postUtilitySmsSettingsTest = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const integrationCtx = await getUtilityIntegrationContext(ctx.utilityCompanyId);
    if (!integrationCtx) {
      return res.status(404).json({ success: false, error: "Service provider not found" });
    }

    const parsed = smsSettingsTestSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const auth = await resolveEffectiveSmsAuth(
      ctx.utilityCompanyId,
      integrationCtx.parentCompanyId,
      parsed.data,
    );

    if (!auth) {
      return res.status(400).json({
        success: false,
        error:
          "Provide username and apiPassword, or configure SMS on the property company first.",
      });
    }

    const tokenResult = await fetchHormuudToken(auth.username, auth.password);

    return res.status(200).json({
      success: true,
      message: "Connection OK — Hormuud token issued successfully.",
      data: {
        provider: "hormuud",
        expiresInSec: tokenResult.expiresInSec ?? null,
      },
    });
  } catch (error) {
    console.error("postUtilitySmsSettingsTest", error);
    const msg =
      error instanceof Error ? error.message : "Hormuud connection failed";
    return res.status(400).json({
      success: false,
      error: msg,
    });
  }
};

/** POST /api/v1/utility/settings/sms/send-test */
export const postUtilitySmsSettingsSendTest = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const integrationCtx = await getUtilityIntegrationContext(ctx.utilityCompanyId);
    if (!integrationCtx) {
      return res.status(404).json({ success: false, error: "Service provider not found" });
    }

    const parsed = smsSettingsSendTestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const auth = await resolveEffectiveSmsAuth(
      ctx.utilityCompanyId,
      integrationCtx.parentCompanyId,
      parsed.data,
    );

    if (!auth) {
      return res.status(400).json({
        success: false,
        error: "Save SMS credentials first or configure them on the property company.",
      });
    }

    const mobile = normalizeSmsPhone(parsed.data.toPhone);
    if (!mobile) {
      return res.status(400).json({
        success: false,
        error: "Invalid phone number",
      });
    }

    await sendHormuudSms({
      username: auth.username,
      password: auth.password,
      mobile,
      message: parsed.data.message,
      senderid: auth.senderId.trim(),
      refid: `test-${Date.now()}`,
    });

    return res.status(200).json({
      success: true,
      message: "Test SMS submitted to Hormuud API",
    });
  } catch (error) {
    console.error("postUtilitySmsSettingsSendTest", error);
    const msg =
      error instanceof Error ? error.message : "Failed to send test SMS";
    return res.status(400).json({
      success: false,
      error: msg,
    });
  }
};
