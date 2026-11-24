import {
  OutboundMessageChannel,
  OutboundMessageStatus,
} from "@prisma/client";
import {
  sendResendMessage,
  type ResendAttachment,
  type ResendConfig,
} from "@/services/integration/resend.service";
import {
  sendWhatsAppWebDocument,
  sendWhatsAppWebMessage,
  sessionKeyFromScope,
  type WhatsAppWebScope,
} from "@/services/integration/whatsapp-web.service";
import { buildWhatsAppHooks } from "@/services/integration/whatsapp-settings.helper";
import { recordOutboundMessage } from "@/services/messaging/outbound-message-record";
import { redactForLog, type LogRedaction } from "@/services/messaging/log-redaction";

/**
 * Logged send paths for Messages that carry rich content (HTML email with
 * attachments, WhatsApp documents). Each call sends once and writes one
 * `OutboundMessage` row (SENT or FAILED with error). Never throws on a send
 * failure — the caller gets `{ success: false, error }`.
 *
 * Plain SMS goes through `sendSmsLogged`, which logs itself.
 */

export type LoggedSendResult =
  | { success: true; providerMessageId?: string | null }
  | { success: false; error: string };

type RelatedEntity = {
  companyId: string;
  sentById?: string | null;
  relatedType?: string | null;
  relatedId?: string | null;
};

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function htmlToText(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export async function sendEmailLogged(
  input: RelatedEntity & {
    /** Resolved Resend config; null means email is not configured. */
    config: ResendConfig | null;
    to: string;
    subject: string;
    html: string;
    text?: string;
    attachments?: ResendAttachment[];
  },
): Promise<LoggedSendResult> {
  const log = {
    companyId: input.companyId,
    sentById: input.sentById,
    channel: OutboundMessageChannel.EMAIL,
    to: input.to,
    subject: input.subject,
    body: input.html,
    relatedType: input.relatedType,
    relatedId: input.relatedId,
  };

  if (!input.config) {
    const error = "Email is not configured";
    void recordOutboundMessage({
      ...log,
      status: OutboundMessageStatus.FAILED,
      error,
    });
    return { success: false, error };
  }

  try {
    const result = await sendResendMessage({
      config: input.config,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text ?? htmlToText(input.html),
      attachments: input.attachments,
    });
    void recordOutboundMessage({
      ...log,
      status: OutboundMessageStatus.SENT,
      providerMessageId: result.messageId,
    });
    return { success: true, providerMessageId: result.messageId };
  } catch (err) {
    const error = errorMessage(err);
    void recordOutboundMessage({
      ...log,
      status: OutboundMessageStatus.FAILED,
      error,
    });
    return { success: false, error };
  }
}

export async function sendWhatsAppLogged(
  input: RelatedEntity & {
    /** Which linked WhatsApp session sends (company, utility, platform). */
    scope: WhatsAppWebScope;
    to: string;
    body: string;
    /** When set, sends the PDF with `body` as caption. */
    document?: { base64: string; filename: string };
    /**
     * Secrets in `body` that the log must not keep (./log-redaction.ts). The session is still sent
     * `body` as it is; the OutboundMessage row and the error keep the marker. Unset: nothing changes.
     */
    redactInLog?: LogRedaction[] | null;
  },
): Promise<LoggedSendResult> {
  const log = {
    companyId: input.companyId,
    sentById: input.sentById,
    channel: OutboundMessageChannel.WHATSAPP,
    to: input.to,
    body: redactForLog(input.body, input.redactInLog),
    relatedType: input.relatedType,
    relatedId: input.relatedId,
  };

  try {
    const sessionKey = sessionKeyFromScope(input.scope);
    const hooks = buildWhatsAppHooks(input.scope);
    if (input.document) {
      await sendWhatsAppWebDocument(
        sessionKey,
        input.to,
        input.document.base64,
        input.document.filename,
        input.body,
        hooks,
      );
    } else {
      await sendWhatsAppWebMessage(sessionKey, input.to, input.body, hooks);
    }
    void recordOutboundMessage({ ...log, status: OutboundMessageStatus.SENT });
    return { success: true };
  } catch (err) {
    const error = redactForLog(errorMessage(err), input.redactInLog);
    void recordOutboundMessage({
      ...log,
      status: OutboundMessageStatus.FAILED,
      error,
    });
    return { success: false, error };
  }
}
