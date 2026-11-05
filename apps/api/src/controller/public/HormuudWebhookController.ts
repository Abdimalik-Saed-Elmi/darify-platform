import { Request, Response } from "express";
import type { Prisma } from "@prisma/client";
import { SmsOutboundStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";

function flattenPayload(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.query)) {
    if (typeof v === "string") out[k] = v;
    else if (Array.isArray(v) && typeof v[0] === "string") out[k] = v[0];
  }
  const body = req.body as Record<string, unknown> | null | undefined;
  if (body && typeof body === "object" && !Buffer.isBuffer(body)) {
    for (const [k, v] of Object.entries(body)) {
      if (v !== undefined && v !== null) out[k] = String(v);
    }
  }
  return out;
}

function pickCi(params: Record<string, string>, pattern: RegExp): string | undefined {
  for (const [k, v] of Object.entries(params)) {
    if (pattern.test(k)) return v;
  }
  return undefined;
}

function mapDlrStatus(raw: string): SmsOutboundStatus | null {
  const x = raw.trim().toLowerCase();
  if (!x) return null;
  if (
    x.includes("deliv") ||
    x === "1" ||
    x === "delivered" ||
    x === "ok"
  ) {
    return SmsOutboundStatus.DELIVERED;
  }
  if (
    x.includes("fail") ||
    x.includes("reject") ||
    x.includes("undeliv") ||
    x.includes("expir") ||
    x.includes("unknown") ||
    x === "2"
  ) {
    return SmsOutboundStatus.FAILED;
  }
  return null;
}

function parseOptionalDate(raw: string): Date | undefined {
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export const hormuudDlrWebhook = async (req: Request, res: Response) => {
  try {
    const token =
      typeof req.query.token === "string"
        ? req.query.token
        : Array.isArray(req.query.token)
          ? String(req.query.token[0])
          : "";
    if (!token) {
      return res.status(400).send("missing token");
    }

    const settings = await prisma.companySmsSettings.findFirst({
      where: { dlrWebhookSecret: token },
    });
    if (!settings) {
      return res.status(403).send("forbidden");
    }

    const flat = flattenPayload(req);
    const messageId =
      pickCi(flat, /^MessageID$/i) ??
      pickCi(flat, /^messageid$/i) ??
      pickCi(flat, /^MessageId$/i);

    if (!messageId) {
      return res.status(400).send("missing MessageID");
    }

    const dlrStatusRaw =
      pickCi(flat, /^DLRStatus$/i) ??
      pickCi(flat, /^dlrstatus$/i) ??
      "";

    const dlrTimeRaw =
      pickCi(flat, /^DLRTime$/i) ?? pickCi(flat, /^dlrtime$/i);

    const msg = await prisma.smsMessage.findFirst({
      where: {
        companyId: settings.companyId,
        providerMessageId: messageId,
      },
    });

    if (!msg) {
      logger.warn("DLR for unknown MessageID", {
        companyId: settings.companyId,
        messageId,
      });
      return res.status(404).send("unknown message");
    }

    const nextStatus = mapDlrStatus(dlrStatusRaw);
    let deliveredAt = msg.deliveredAt;

    if (nextStatus === SmsOutboundStatus.DELIVERED) {
      deliveredAt = dlrTimeRaw
        ? parseOptionalDate(dlrTimeRaw) ?? new Date()
        : new Date();
    }
    if (nextStatus === SmsOutboundStatus.FAILED) {
      deliveredAt = null;
    }

    const dlrPayload = flat as unknown as Prisma.InputJsonValue;

    await prisma.smsMessage.update({
      where: { id: msg.id },
      data: {
        ...(nextStatus ? { status: nextStatus } : {}),
        ...(nextStatus === SmsOutboundStatus.DELIVERED ||
        nextStatus === SmsOutboundStatus.FAILED
          ? { deliveredAt }
          : {}),
        dlrPayload,
      },
    });

    return res.status(200).send("OK");
  } catch (e) {
    logger.error("hormuudDlrWebhook", e);
    return res.status(500).send("error");
  }
};
