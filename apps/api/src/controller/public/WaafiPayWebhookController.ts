import { Request, Response } from "express";
import type { Prisma } from "@prisma/client";
import logger from "@/utils/logger";
import { paymentRailHandler, paymentRailKindOf } from "@/services/books/ports/payment-rail-port";
import {
  decryptWebhookSigningSecret,
  isHppWebhookPayload,
  isWaafiWebhookEventProcessed,
  recordWaafiWebhookEvent,
  resolveCompanyWaafiSettings,
  verifyWaafiPayWebhookSignature,
} from "@/services/waafipay-webhook.service";

function extractToken(req: Request): string {
  if (typeof req.query.token === "string") return req.query.token;
  if (Array.isArray(req.query.token) && typeof req.query.token[0] === "string") {
    return req.query.token[0];
  }
  return "";
}

function headerValue(req: Request, name: string): string | undefined {
  const value = req.headers[name.toLowerCase()];
  if (typeof value === "string" && value.trim()) return value.trim();
  if (Array.isArray(value) && typeof value[0] === "string") return value[0].trim();
  return undefined;
}

export const waafiPayCallbackWebhook = async (req: Request, res: Response) => {
  const userAgent = headerValue(req, "user-agent") ?? "";
  const eventId = headerValue(req, "x-webhook-event-id");
  const body = req.body;

  try {
    if (isHppWebhookPayload(body) && body.event === "webhook.test") {
      logger.info("WaafiPay webhook test ping received", {
        merchantUid: body.merchant_uid,
        userAgent,
      });
      return res.status(200).send("OK");
    }

    const token = extractToken(req);
    const merchantUid = isHppWebhookPayload(body) ? body.merchant_uid : undefined;
    const settings = await resolveCompanyWaafiSettings({ token, merchantUid });

    if (!settings) {
      logger.warn("WaafiPay webhook: company not resolved", { token: !!token, merchantUid });
      return res.status(403).send("forbidden");
    }

    if (isHppWebhookPayload(body)) {
      const signingSecret = decryptWebhookSigningSecret(
        settings.webhookSigningSecretEncrypted,
      );

      if (!signingSecret) {
        logger.warn("WaafiPay HPP webhook rejected: signing secret not configured", {
          companyId: settings.companyId,
          event: body.event,
        });
        return res.status(400).send("webhook signing secret not configured");
      }

      const verified = verifyWaafiPayWebhookSignature(req, signingSecret);
      if (!verified.ok) {
        logger.warn("WaafiPay webhook signature verification failed", {
          companyId: settings.companyId,
          reason: verified.reason,
          event: body.event,
        });
        return res.status(400).send("invalid webhook");
      }

      if (eventId && (await isWaafiWebhookEventProcessed(eventId))) {
        logger.info("WaafiPay webhook duplicate event acknowledged", {
          companyId: settings.companyId,
          eventId,
        });
        return res.status(200).send("OK");
      }

      logger.info("WaafiPay webhook received", {
        companyId: settings.companyId,
        event: body.event,
        status: body.payment?.status,
        referenceId: body.payment?.reference_id,
        eventId,
        userAgent,
      });

      // R9-25: handed to the module by the transaction's kind. The handler finds its own
      // transaction and document (a refund may be reported by the provider's own transaction id),
      // and keeps the amount check and the ended-transaction rule where they were. With no
      // handler registered this throws before the event is recorded as processed: 500, re-delivered.
      await paymentRailHandler(paymentRailKindOf()).handleSignedEvent({
        companyId: settings.companyId,
        payload: body,
        rawPayload: body as unknown as Prisma.InputJsonValue,
      });

      if (eventId) {
        await recordWaafiWebhookEvent({
          eventId,
          companyId: settings.companyId,
          event: body.event,
        });
      }

      return res.status(200).send("OK");
    }

    // Only a signed message is believed. The old callback with nothing but the token in its address is gone.
    logger.warn("WaafiPay callback without a signature refused", {
      companyId: settings.companyId,
      method: req.method,
    });
    return res.status(403).send("forbidden");
  } catch (error) {
    logger.error("waafiPayCallbackWebhook", error);
    return res.status(500).send("error");
  }
};
