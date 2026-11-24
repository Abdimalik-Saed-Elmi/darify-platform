import { createHmac, timingSafeEqual } from "crypto";
import type { Request } from "express";
import prisma from "@/lib/prisma";
import {
  decryptSmsSecret,
  encryptSmsSecret,
} from "@/utils/sms-credentials-crypto";
import logger from "@/utils/logger";

export type WaafiPayWebhookPayment = {
  transaction_id?: string;
  order_id?: string;
  transfer_code?: string;
  amount?: number;
  currency?: string;
  payment_method?: string;
  status?: string;
  reference_id?: string;
  channel?: string;
  description?: string;
  date?: string;
};

export type WaafiPayWebhookPayload = {
  event: string;
  message?: string;
  merchant_id?: number;
  merchant_uid?: string;
  user_id?: string;
  customer_identity?: string;
  cardholder_name?: string;
  payment?: WaafiPayWebhookPayment;
};

const WEBHOOK_TIMESTAMP_TOLERANCE_SEC = 300;

export function isHppWebhookPayload(body: unknown): body is WaafiPayWebhookPayload {
  return (
    typeof body === "object" &&
    body !== null &&
    "event" in body &&
    typeof (body as WaafiPayWebhookPayload).event === "string"
  );
}

export function getWebhookRawBody(req: Request): Buffer | string {
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
  if (typeof req.rawBody === "string") return req.rawBody;
  if (Buffer.isBuffer(req.body)) return req.body;
  return JSON.stringify(req.body ?? {});
}

function headerValue(req: Request, name: string): string | undefined {
  const value = req.headers[name.toLowerCase()];
  if (typeof value === "string" && value.trim()) return value.trim();
  if (Array.isArray(value) && typeof value[0] === "string") return value[0].trim();
  return undefined;
}

export function verifyWaafiPayWebhookSignature(
  req: Request,
  secret: string,
): { ok: true } | { ok: false; reason: string } {
  const timestamp = headerValue(req, "x-webhook-timestamp");
  const eventId = headerValue(req, "x-webhook-event-id");
  const signature = headerValue(req, "x-webhook-signature");

  if (!timestamp || !eventId || !signature) {
    return { ok: false, reason: "missing webhook signature headers" };
  }

  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) {
    return { ok: false, reason: "invalid webhook timestamp" };
  }

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > WEBHOOK_TIMESTAMP_TOLERANCE_SEC) {
    return { ok: false, reason: "webhook timestamp too old" };
  }

  const rawBody = getWebhookRawBody(req);
  const signingString = `${timestamp}.${eventId}.${rawBody}`;
  const expected = createHmac("sha256", secret).update(signingString).digest("hex");

  try {
    const sigBuf = Buffer.from(signature, "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      return { ok: false, reason: "invalid webhook signature" };
    }
  } catch {
    return { ok: false, reason: "invalid webhook signature" };
  }

  return { ok: true };
}

export async function isWaafiWebhookEventProcessed(
  eventId: string,
): Promise<boolean> {
  const row = await prisma.waafiPayWebhookEvent.findUnique({
    where: { eventId },
    select: { id: true },
  });
  return row !== null;
}

export async function recordWaafiWebhookEvent(input: {
  eventId: string;
  companyId?: string;
  event?: string;
}): Promise<void> {
  try {
    await prisma.waafiPayWebhookEvent.create({
      data: {
        eventId: input.eventId,
        companyId: input.companyId,
        event: input.event,
      },
    });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code: string }).code === "P2002"
    ) {
      return;
    }
    throw error;
  }
}

export function decryptWebhookSigningSecret(
  encrypted: string | null | undefined,
): string | null {
  if (!encrypted) return null;
  try {
    return decryptSmsSecret(encrypted);
  } catch (error) {
    logger.error("Failed to decrypt WaafiPay webhook signing secret", error);
    return null;
  }
}

export function encryptWebhookSigningSecret(secret: string): string {
  return encryptSmsSecret(secret);
}

export async function resolveCompanyWaafiSettings(input: {
  token?: string;
  merchantUid?: string;
}) {
  if (input.token) {
    const byToken = await prisma.companyWaafiPaySettings.findFirst({
      where: { webhookSecret: input.token },
    });
    if (byToken) return byToken;
  }

  const merchantUid = input.merchantUid?.trim();
  if (merchantUid) {
    return prisma.companyWaafiPaySettings.findFirst({
      where: {
        merchantUid: { equals: merchantUid, mode: "insensitive" },
      },
    });
  }

  return null;
}

export function extractWebhookReferenceId(
  payload: WaafiPayWebhookPayload,
): string | undefined {
  const ref = payload.payment?.reference_id?.trim();
  return ref || undefined;
}
