import { Request, Response } from "express";
import { randomBytes } from "crypto";
import prisma from "@/lib/prisma";
import { getOrCreatePlatformIntegrationSettings } from "@/utils/platform-integration-settings";
import {
  decryptIntegrationSecret,
  encryptIntegrationSecret,
  isIntegrationCryptoConfigured,
} from "@/utils/integration-credentials-crypto";
import {
  verifyWaafiPayCredentials,
  type WaafiPayCredentials,
} from "@/services/waafipay.service";

function publicPlatformWaafiPayload(
  row: Awaited<ReturnType<typeof getOrCreatePlatformIntegrationSettings>>,
  webhookUrlHint?: string | null,
) {
  return {
    scope: "platform" as const,
    configured: Boolean(
      row.waafiEnabled &&
        row.merchantUid &&
        row.apiUserId &&
        row.apiKeyEncrypted,
    ),
    cryptoConfigured: isIntegrationCryptoConfigured(),
    waafiEnabled: row.waafiEnabled,
    merchantUid: row.merchantUid ?? "",
    apiUserId: row.apiUserId ?? "",
    hasApiKey: Boolean(row.apiKeyEncrypted),
    environment: row.environment,
    apiUrl: row.apiUrl ?? "",
    webhookSecret: row.webhookSecret ?? "",
    webhookUrlHint,
    lastVerifiedAt: row.waafiLastVerifiedAt?.toISOString() ?? null,
  };
}

/** GET /global/settings/integrations/waafipay */
export const getPlatformWaafiPaySettings = async (_req: Request, res: Response) => {
  try {
    const row = await getOrCreatePlatformIntegrationSettings();
    const base =
      process.env.API_PUBLIC_URL?.replace(/\/$/, "") ||
      process.env.APP_URL?.replace(/\/$/, "") ||
      "";
    const webhookUrlHint =
      base && row.webhookSecret
        ? `${base}/api/v1/webhooks/waafipay/platform?token=${encodeURIComponent(row.webhookSecret)}`
        : null;

    return res.status(200).json({
      success: true,
      data: publicPlatformWaafiPayload(row, webhookUrlHint),
    });
  } catch (error) {
    console.error("getPlatformWaafiPaySettings", error);
    return res.status(500).json({ success: false, error: "Failed to fetch WaafiPay settings" });
  }
};

/** PUT /global/settings/integrations/waafipay */
export const putPlatformWaafiPaySettings = async (req: Request, res: Response) => {
  try {
    if (!isIntegrationCryptoConfigured()) {
      return res.status(503).json({
        success: false,
        error: "CREDENTIALS_ENCRYPTION_KEY is not configured.",
      });
    }

    const body = req.body as Record<string, unknown>;
    const existing = await getOrCreatePlatformIntegrationSettings();
    const update: Record<string, unknown> = {};

    if (body.waafiEnabled !== undefined) update.waafiEnabled = Boolean(body.waafiEnabled);
    if (body.merchantUid !== undefined) update.merchantUid = String(body.merchantUid).trim() || null;
    if (body.apiUserId !== undefined) update.apiUserId = String(body.apiUserId).trim() || null;
    if (body.environment !== undefined) update.environment = body.environment;
    if (body.apiUrl !== undefined) update.apiUrl = String(body.apiUrl).trim() || null;

    if (body.apiKey && String(body.apiKey).trim()) {
      update.apiKeyEncrypted = encryptIntegrationSecret(String(body.apiKey).trim());
    }

    if (!existing.webhookSecret && !body.webhookSecret) {
      update.webhookSecret = randomBytes(24).toString("hex");
    } else if (body.webhookSecret && String(body.webhookSecret).trim()) {
      update.webhookSecret = String(body.webhookSecret).trim();
    }

    const saved = await prisma.platformIntegrationSettings.update({
      where: { id: existing.id },
      data: update,
    });

    const merchantUid = (update.merchantUid as string) ?? saved.merchantUid;
    const apiUserId = (update.apiUserId as string) ?? saved.apiUserId;
    const apiKeyPlain =
      body.apiKey && String(body.apiKey).trim()
        ? String(body.apiKey).trim()
        : saved.apiKeyEncrypted
          ? decryptIntegrationSecret(saved.apiKeyEncrypted)
          : null;

    if (apiKeyPlain && merchantUid && apiUserId) {
      const creds: WaafiPayCredentials = {
        merchantUid,
        apiUserId,
        apiKey: apiKeyPlain,
        environment: saved.environment,
        apiUrl: saved.apiUrl ?? undefined,
      };
      await verifyWaafiPayCredentials(creds);
      await prisma.platformIntegrationSettings.update({
        where: { id: saved.id },
        data: { waafiLastVerifiedAt: new Date(), waafiEnabled: true },
      });
    }

    const refreshed = await getOrCreatePlatformIntegrationSettings();
    const base =
      process.env.API_PUBLIC_URL?.replace(/\/$/, "") ||
      process.env.APP_URL?.replace(/\/$/, "") ||
      "";
    const webhookUrlHint =
      base && refreshed.webhookSecret
        ? `${base}/api/v1/webhooks/waafipay/platform?token=${encodeURIComponent(refreshed.webhookSecret)}`
        : null;

    return res.status(200).json({
      success: true,
      data: publicPlatformWaafiPayload(refreshed, webhookUrlHint),
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to save WaafiPay settings";
    return res.status(400).json({ success: false, error: msg });
  }
};

/** POST /global/settings/integrations/waafipay/test */
export const postPlatformWaafiPayTest = async (req: Request, res: Response) => {
  try {
    const body = req.body as Record<string, unknown>;
    const stored = await getOrCreatePlatformIntegrationSettings();

    const merchantUid =
      (body.merchantUid as string)?.trim() || stored.merchantUid || "";
    const apiUserId =
      (body.apiUserId as string)?.trim() || stored.apiUserId || "";
    const apiKey =
      (body.apiKey as string)?.trim() ||
      (stored.apiKeyEncrypted
        ? decryptIntegrationSecret(stored.apiKeyEncrypted)
        : "");

    if (!merchantUid || !apiUserId || !apiKey) {
      return res.status(400).json({
        success: false,
        error: "merchantUid, apiUserId, and apiKey are required",
      });
    }

    const result = await verifyWaafiPayCredentials({
      merchantUid,
      apiUserId,
      apiKey,
      environment: (body.environment as WaafiPayCredentials["environment"]) ?? stored.environment,
      apiUrl: (body.apiUrl as string) ?? stored.apiUrl ?? undefined,
    });

    return res.status(200).json({ success: true, message: result.message });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "WaafiPay test failed";
    return res.status(400).json({ success: false, error: msg });
  }
};
