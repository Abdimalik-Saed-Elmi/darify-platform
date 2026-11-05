import { Request, Response } from "express";
import { getOrCreatePlatformIntegrationSettings } from "@/utils/platform-integration-settings";
import { finalizePlatformWaafiPayment } from "@/controller/global/billing/PlatformWaafiPayController";
import type { WaafiPayResponse } from "@/services/waafipay.service";

function extractToken(req: Request): string {
  if (typeof req.query.token === "string") return req.query.token;
  if (Array.isArray(req.query.token) && typeof req.query.token[0] === "string") {
    return req.query.token[0];
  }
  return "";
}

function extractReferenceId(body: unknown): string | undefined {
  if (!body || typeof body !== "object") return undefined;
  const b = body as Record<string, unknown>;
  const params = b.params as Record<string, unknown> | undefined;
  if (typeof params?.referenceId === "string") return params.referenceId;
  if (typeof b.referenceId === "string") return b.referenceId;
  return undefined;
}

/** POST/GET /api/v1/webhooks/waafipay/platform?token=... */
export const platformWaafiPayWebhook = async (req: Request, res: Response) => {
  try {
    const token = extractToken(req);
    const settings = await getOrCreatePlatformIntegrationSettings();

    if (!settings.webhookSecret || token !== settings.webhookSecret) {
      return res.status(401).json({ success: false, error: "Invalid webhook token" });
    }

    const referenceId = extractReferenceId(req.body);
    if (!referenceId) {
      return res.status(400).json({ success: false, error: "Missing referenceId" });
    }

    const result = await finalizePlatformWaafiPayment({
      referenceId,
      waafiResponse: req.body as WaafiPayResponse,
    });

    if (!result) {
      return res.status(404).json({ success: false, error: "Transaction not found" });
    }

    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    console.error("platformWaafiPayWebhook", error);
    return res.status(500).json({ success: false, error: "Webhook processing failed" });
  }
};
