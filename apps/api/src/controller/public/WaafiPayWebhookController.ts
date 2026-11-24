import { Request, Response } from "express";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { assertPaymentRailKindsHandled, paymentRailHandler, paymentRailKindOf } from "@/services/books/ports/payment-rail-port";
import type { WaafiPayResponse } from "@/services/waafipay.service";
import {
  decryptWebhookSigningSecret,
  extractWebhookReferenceId,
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

function flattenPayload(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.query)) {
    if (typeof v === "string") out[k] = v;
    else if (Array.isArray(v) && typeof v[0] === "string") out[k] = v[0];
  }
  const body = req.body as Record<string, unknown> | null | undefined;
  if (body && typeof body === "object" && !Buffer.isBuffer(body)) {
    for (const [k, v] of Object.entries(body)) {
      if (v !== undefined && v !== null) {
        out[k] = typeof v === "object" ? JSON.stringify(v) : String(v);
      }
    }
  }
  return out;
}

function extractReferenceId(flat: Record<string, string>, body: unknown): string | undefined {
  if (isHppWebhookPayload(body)) {
    return extractWebhookReferenceId(body);
  }

  if (typeof body === "object" && body !== null) {
    const b = body as Record<string, unknown>;
    const params = b.params as Record<string, unknown> | undefined;
    const fromParams = params?.referenceId;
    if (typeof fromParams === "string" && fromParams) return fromParams;
    if (typeof b.referenceId === "string" && b.referenceId) return b.referenceId;
  }

  return (
    flat.referenceId ||
    flat.ReferenceId ||
    flat.reference_id ||
    undefined
  );
}

function extractWaafiResponse(body: unknown, flat: Record<string, string>): WaafiPayResponse {
  if (typeof body === "object" && body !== null && "responseCode" in body) {
    return body as WaafiPayResponse;
  }

  return {
    responseCode: flat.responseCode || flat.ResponseCode || "",
    responseMsg: flat.responseMsg || flat.ResponseMsg || "",
    params: {
      referenceId: extractReferenceId(flat, body),
      state: flat.state || flat.State,
    },
  };
}

async function handleLegacyCallback(
  req: Request,
  res: Response,
  settings: { companyId: string },
): Promise<Response> {
  const flat = flattenPayload(req);
  const referenceId = extractReferenceId(flat, req.body);

  if (!referenceId) {
    return res.status(400).send("missing referenceId");
  }

  const tx = await prisma.waafiPayTransaction.findUnique({
    where: { referenceId },
  });

  if (!tx || tx.companyId !== settings.companyId) {
    logger.warn("WaafiPay legacy webhook for unknown reference", { referenceId });
    return res.status(200).send("OK");
  }

  // R9-25: the module whose document this transaction pays for, by the transaction's kind. Resolved
  // before anything is written (the caller has already refused to serve with a kind unhandled).
  const rail = paymentRailHandler(paymentRailKindOf(tx));

  const waafiResponse = extractWaafiResponse(req.body, flat);

  await prisma.waafiPayTransaction.update({
    where: { id: tx.id },
    data: {
      rawResponse: waafiResponse as unknown as Prisma.InputJsonValue,
      responseCode: waafiResponse.responseCode || tx.responseCode,
      responseMsg: waafiResponse.responseMsg || tx.responseMsg,
    },
  });

  try {
    // RC5 (N2): an approval whose finalize throws leaves the WAAFI_APPROVED_NOT_RECORDED row.
    await rail.finalizeApproval(tx, waafiResponse, "the legacy callback");
  } catch (error) {
    if (rail.isExpectedRefusal(error)) {
      logger.warn("WaafiPay legacy webhook finalize", {
        referenceId,
        error: error.message,
      });
    } else {
      throw error;
    }
  }

  return res.status(200).send("OK");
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

    if (!token || settings.webhookSecret !== token) {
      return res.status(403).send("forbidden");
    }

    logger.info("WaafiPay legacy callback received", {
      companyId: settings.companyId,
      method: req.method,
    });

    // R9-25: with no handler registered the callback is refused here, inside this try, so it is
    // answered 500 with the error logged and the provider delivers again. An approval is never
    // acknowledged and dropped.
    assertPaymentRailKindsHandled();
    // Brief 18 (ledger review P21S7-F2): awaited, so that what handleLegacyCallback throws (a
    // database error while the row is read or the approval is recorded) is caught below, logged and
    // answered 500, and the provider delivers again. Returned without `await` it left this function
    // as a rejected promise that Express 4 drops: no answer was sent, and the unhandled rejection
    // stops the process. The approval is still stored on the row before finalize runs and the
    // WAAFI_APPROVED_NOT_RECORDED row is still written, so reconcile and poll retry it as before.
    return await handleLegacyCallback(req, res, settings);
  } catch (error) {
    logger.error("waafiPayCallbackWebhook", error);
    return res.status(500).send("error");
  }
};
