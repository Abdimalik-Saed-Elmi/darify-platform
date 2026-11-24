import {
  OutboundMessageChannel,
  OutboundMessageStatus,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";

/** Best-effort insert when an existing send path succeeds/fails. */
export async function recordOutboundMessage(input: {
  companyId: string;
  sentById?: string | null;
  channel: OutboundMessageChannel;
  to: string;
  subject?: string | null;
  body: string;
  status: OutboundMessageStatus;
  error?: string | null;
  providerMessageId?: string | null;
  relatedType?: string | null;
  relatedId?: string | null;
}): Promise<void> {
  try {
    await prisma.outboundMessage.create({
      data: {
        companyId: input.companyId,
        sentById: input.sentById ?? undefined,
        channel: input.channel,
        to: input.to.trim(),
        subject: input.subject?.trim() || null,
        body: input.body,
        status: input.status,
        error: input.error ?? null,
        providerMessageId: input.providerMessageId ?? null,
        relatedType: input.relatedType ?? null,
        relatedId: input.relatedId ?? null,
      },
    });
  } catch (err) {
    logger.warn("recordOutboundMessage failed (non-fatal)", {
      channel: input.channel,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
