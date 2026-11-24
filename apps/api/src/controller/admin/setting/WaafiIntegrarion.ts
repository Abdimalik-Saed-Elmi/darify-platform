import { Request, Response } from "express";
import { WaafiPayEnvironment } from "@prisma/client";
import { randomBytes } from "crypto";
import { z } from "zod";
import prisma from "@/lib/prisma";
import {
  decryptSmsSecret,
  encryptSmsSecret,
  isSmsCryptoConfigured,
} from "@/utils/sms-credentials-crypto";
import {
  verifyWaafiPayCredentials,
  type WaafiPayCredentials,
} from "@/services/waafipay.service";
import { encryptWebhookSigningSecret } from "@/services/waafipay-webhook.service";

const optionalTrimmed = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v === null || v === undefined) return undefined;
    const s = String(v).trim();
    return s === "" ? undefined : s;
  });

const waafiPayPutSchema = z.object({
  merchantUid: optionalTrimmed,
  apiUserId: optionalTrimmed,
  apiKey: optionalTrimmed,
  environment: z.enum(["SANDBOX", "PRODUCTION"]).optional(),
  apiUrl: optionalTrimmed,
  defaultCurrency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter code")
    .optional(),
  defaultAccountId: optionalTrimmed,
  webhookSigningSecret: optionalTrimmed,
});

const waafiPayTestSchema = z.object({
  merchantUid: optionalTrimmed,
  apiUserId: optionalTrimmed,
  apiKey: optionalTrimmed,
  environment: z.enum(["SANDBOX", "PRODUCTION"]).optional(),
  apiUrl: optionalTrimmed,
});

const getCompanyIdOrRespond = (req: Request, res: Response): string | null => {
  const companyId = (req as { user?: { companyId?: string } }).user?.companyId;
  if (!companyId) {
    res.status(400).json({ success: false, error: "Company ID required" });
    return null;
  }
  return companyId;
};

function publicSettingsResponse(
  row: {
    merchantUid: string;
    apiUserId: string;
    apiKeyEncrypted: string;
    environment: WaafiPayEnvironment;
    apiUrl: string | null;
    defaultCurrency: string;
    defaultAccountId: string | null;
    webhookSecret: string | null;
    webhookSigningSecretEncrypted: string | null;
    lastVerifiedAt: Date | null;
  } | null,
  webhookUrlHint?: string,
) {
  if (!row) {
    return {
      configured: false,
      cryptoConfigured: isSmsCryptoConfigured(),
      merchantUid: "",
      apiUserId: "",
      environment: "SANDBOX" as const,
      apiUrl: "",
      defaultCurrency: "USD",
      defaultAccountId: "",
      apiKeyConfigured: false,
      lastVerifiedAt: null,
      webhookUrlHint: webhookUrlHint ?? "",
      webhookSecretConfigured: false,
      webhookSigningSecretConfigured: false,
    };
  }

  return {
    configured: true,
    cryptoConfigured: isSmsCryptoConfigured(),
    merchantUid: row.merchantUid,
    apiUserId: row.apiUserId,
    environment: row.environment,
    apiUrl: row.apiUrl ?? "",
    defaultCurrency: row.defaultCurrency,
    defaultAccountId: row.defaultAccountId ?? "",
    apiKeyConfigured: !!row.apiKeyEncrypted,
    lastVerifiedAt: row.lastVerifiedAt?.toISOString() ?? null,
    webhookUrlHint: webhookUrlHint ?? "",
    webhookSecretConfigured: !!row.webhookSecret,
    webhookSigningSecretConfigured: !!row.webhookSigningSecretEncrypted,
  };
}

function resolveWebhookUrlHint(secret?: string | null): string {
  const base =
    process.env.API_PUBLIC_URL?.replace(/\/$/, "") ||
    `http://localhost:${process.env.PORT || 3000}`;
  if (secret) {
    return `${base}/api/v1/webhooks/waafipay/callback?token=${encodeURIComponent(secret)}`;
  }
  return `${base}/api/v1/webhooks/waafipay/callback?token=<webhook_secret>`;
}

async function resolveCredentialsForTest(
  body: {
    merchantUid?: string;
    apiUserId?: string;
    apiKey?: string;
    environment?: "SANDBOX" | "PRODUCTION";
    apiUrl?: string;
  },
  existing: {
    merchantUid: string;
    apiUserId: string;
    apiKeyEncrypted: string;
    environment: WaafiPayEnvironment;
    apiUrl: string | null;
  } | null,
): Promise<WaafiPayCredentials> {
  const merchantUid = body.merchantUid ?? existing?.merchantUid;
  const apiUserId = body.apiUserId ?? existing?.apiUserId;
  const environment =
    body.environment ?? existing?.environment ?? WaafiPayEnvironment.SANDBOX;
  const apiUrl = body.apiUrl ?? existing?.apiUrl ?? undefined;

  if (!merchantUid?.trim() || !apiUserId?.trim()) {
    throw new Error("Merchant UID and API user ID are required");
  }

  let apiKey = body.apiKey?.trim();
  if (!apiKey) {
    if (!existing?.apiKeyEncrypted) {
      throw new Error("API key is required");
    }
    apiKey = decryptSmsSecret(existing.apiKeyEncrypted);
  }

  return {
    merchantUid: merchantUid.trim(),
    apiUserId: apiUserId.trim(),
    apiKey,
    environment,
    apiUrl: apiUrl?.trim() || undefined,
  };
}

/** GET /api/v1/admin/settings/waafipay */
export const getWaafiPaySettings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const row = await prisma.companyWaafiPaySettings.findUnique({
      where: { companyId },
    });

    return res.status(200).json({
      success: true,
      data: publicSettingsResponse(row, resolveWebhookUrlHint(row?.webhookSecret)),
    });
  } catch (error) {
    console.error("getWaafiPaySettings", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch WaafiPay settings",
    });
  }
};

/** PUT /api/v1/admin/settings/waafipay */
export const putWaafiPaySettings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    if (!isSmsCryptoConfigured()) {
      return res.status(503).json({
        success: false,
        error:
          "SMS_CREDENTIALS_KEY is not set on the server; cannot store payment credentials securely.",
      });
    }

    const parsed = waafiPayPutSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const body = parsed.data;
    const existing = await prisma.companyWaafiPaySettings.findUnique({
      where: { companyId },
    });

    const merchantUid = body.merchantUid ?? existing?.merchantUid;
    const apiUserId = body.apiUserId ?? existing?.apiUserId;

    if (!merchantUid?.trim() || !apiUserId?.trim()) {
      return res.status(400).json({
        success: false,
        error: "Merchant UID and API user ID are required",
      });
    }

    let apiKeyEncrypted = existing?.apiKeyEncrypted;
    if (body.apiKey) {
      apiKeyEncrypted = encryptSmsSecret(body.apiKey);
    } else if (!apiKeyEncrypted) {
      return res.status(400).json({
        success: false,
        error: "API key is required on first setup",
      });
    }

    const environment =
      body.environment ?? existing?.environment ?? WaafiPayEnvironment.SANDBOX;
    const defaultCurrency =
      body.defaultCurrency ?? existing?.defaultCurrency ?? "USD";
    const defaultAccountId =
      body.defaultAccountId !== undefined
        ? body.defaultAccountId ?? null
        : existing?.defaultAccountId ?? null;
    const apiUrl =
      body.apiUrl !== undefined ? body.apiUrl ?? null : existing?.apiUrl ?? null;

    let webhookSecret = existing?.webhookSecret;
    if (!webhookSecret) {
      webhookSecret = randomBytes(24).toString("hex");
    }

    let webhookSigningSecretEncrypted = existing?.webhookSigningSecretEncrypted;
    if (body.webhookSigningSecret) {
      webhookSigningSecretEncrypted = encryptWebhookSigningSecret(body.webhookSigningSecret);
    }

    const creds = await resolveCredentialsForTest(
      {
        merchantUid,
        apiUserId,
        apiKey: body.apiKey,
        environment,
        apiUrl: apiUrl ?? undefined,
      },
      existing,
    );

    await verifyWaafiPayCredentials(creds);

    const userId = (req as { user?: { id?: string } }).user?.id;
    const now = new Date();

    const row = existing
      ? await prisma.companyWaafiPaySettings.update({
          where: { companyId },
          data: {
            merchantUid: merchantUid.trim(),
            apiUserId: apiUserId.trim(),
            apiKeyEncrypted,
            environment,
            apiUrl,
            defaultCurrency,
            defaultAccountId,
            webhookSecret,
            webhookSigningSecretEncrypted,
            lastVerifiedAt: now,
            updatedByUserId: userId,
          },
        })
      : await prisma.companyWaafiPaySettings.create({
          data: {
            companyId,
            merchantUid: merchantUid.trim(),
            apiUserId: apiUserId.trim(),
            apiKeyEncrypted: apiKeyEncrypted!,
            environment,
            apiUrl,
            defaultCurrency,
            defaultAccountId,
            webhookSecret,
            webhookSigningSecretEncrypted,
            lastVerifiedAt: now,
            updatedByUserId: userId,
          },
        });

    return res.status(200).json({
      success: true,
      data: publicSettingsResponse(row, resolveWebhookUrlHint(row.webhookSecret)),
      message: "WaafiPay credentials saved and verified",
    });
  } catch (error) {
    console.error("putWaafiPaySettings", error);
    return res.status(400).json({
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Failed to save WaafiPay settings",
    });
  }
};

/** POST /api/v1/admin/settings/waafipay/test */
export const postWaafiPaySettingsTest = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = waafiPayTestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.companyWaafiPaySettings.findUnique({
      where: { companyId },
    });

    const creds = await resolveCredentialsForTest(parsed.data, existing);
    const result = await verifyWaafiPayCredentials(creds);

    return res.status(200).json({
      success: true,
      message: result.message,
    });
  } catch (error) {
    console.error("postWaafiPaySettingsTest", error);
    return res.status(400).json({
      success: false,
      error:
        error instanceof Error ? error.message : "WaafiPay connection failed",
    });
  }
};
