import {
  OutboundMessageChannel,
  OutboundMessageStatus,
  SmsMessageSource,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import { resolveCompanyResendConfig } from "@/services/integration/company-email";
import { sendResendMessage } from "@/services/integration/resend.service";
import { sendSmsLogged } from "@/services/sms/sms-outbound.service";
import {
  sendWhatsAppWebMessage,
  sessionKeyFromScope,
} from "@/services/integration/whatsapp-web.service";
import { buildWhatsAppHooks } from "@/services/integration/whatsapp-settings.helper";

export type SendOutboundInput = {
  companyId: string;
  sentById?: string | null;
  channel: OutboundMessageChannel;
  to: string;
  subject?: string | null;
  body: string;
  relatedType?: string | null;
  relatedId?: string | null;
};

export type SendOutboundResult = {
  id: string;
  channel: OutboundMessageChannel;
  to: string;
  subject: string | null;
  body: string;
  status: OutboundMessageStatus;
  error: string | null;
  providerMessageId: string | null;
  relatedType: string | null;
  relatedId: string | null;
  sentById: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export { recordOutboundMessage } from "./outbound-message-record";

/**
 * Create OutboundMessage, send via channel credentials, persist final status.
 */
export async function sendOutboundMessage(
  input: SendOutboundInput,
): Promise<SendOutboundResult> {
  const to = input.to.trim();
  const body = input.body.trim();
  const subject = input.subject?.trim() || null;

  if (!to) throw new Error("Recipient is required");
  if (!body) throw new Error("Message body is required");
  if (input.channel === OutboundMessageChannel.EMAIL && !subject) {
    throw new Error("Subject is required for email");
  }

  const row = await prisma.outboundMessage.create({
    data: {
      companyId: input.companyId,
      sentById: input.sentById ?? undefined,
      channel: input.channel,
      to,
      subject,
      body,
      status: OutboundMessageStatus.PENDING,
      relatedType: input.relatedType ?? null,
      relatedId: input.relatedId ?? null,
    },
  });

  try {
    let providerMessageId: string | null = null;

    if (input.channel === OutboundMessageChannel.EMAIL) {
      const config = await resolveCompanyResendConfig(input.companyId);
      if (!config) {
        throw new Error("Email is not configured for this company");
      }
      const result = await sendResendMessage({
        config,
        to,
        subject: subject!,
        text: body,
      });
      providerMessageId = result.messageId;
    } else if (input.channel === OutboundMessageChannel.SMS) {
      if (!input.sentById) {
        throw new Error("Sender user is required for SMS");
      }
      const result = await sendSmsLogged({
        companyId: input.companyId,
        createdById: input.sentById,
        toPhoneRaw: to,
        body,
        source: SmsMessageSource.MANUAL_NOTIFICATION,
        relatedEntityType: input.relatedType,
        relatedEntityId: input.relatedId,
        skipOutboundMirror: true,
      });
      if (result.status === "FAILED") {
        throw new Error(result.failureReason || "SMS send failed");
      }
      providerMessageId = result.providerMessageId;
    } else if (input.channel === OutboundMessageChannel.WHATSAPP) {
      const existing = await prisma.companyWhatsAppSettings.findUnique({
        where: { companyId: input.companyId },
      });
      if (!existing || existing.webStatus !== "ready") {
        throw new Error(
          "WhatsApp Web is not connected. Link your device in Settings first.",
        );
      }
      const scope = { type: "company" as const, companyId: input.companyId };
      const sessionKey = sessionKeyFromScope(scope);
      const hooks = buildWhatsAppHooks(scope);
      await sendWhatsAppWebMessage(sessionKey, to, body, hooks);
    }

    const updated = await prisma.outboundMessage.update({
      where: { id: row.id },
      data: {
        status: OutboundMessageStatus.SENT,
        providerMessageId: providerMessageId ?? undefined,
        error: null,
      },
    });
    return updated;
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    const updated = await prisma.outboundMessage.update({
      where: { id: row.id },
      data: {
        status: OutboundMessageStatus.FAILED,
        error,
      },
    });
    return updated;
  }
}
