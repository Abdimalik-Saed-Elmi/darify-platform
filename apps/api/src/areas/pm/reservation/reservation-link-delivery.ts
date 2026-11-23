/**
 * HOW A RESERVATION LINK LEAVES THE BUILDING (the owner, 18 November 2026, 15:25 sections 1 and 7).
 *
 * Two channels, both through the senders the rest of the system already uses and logs with:
 * `sendSmsLogged` (Hormuud) and `sendWhatsAppLogged` (the Company's linked WhatsApp session).
 *
 * - **A channel that is off refuses by name.** `channelOff` answers the reason, or null when the
 *   channel is on; the service asks it BEFORE a link is written, on the client it was given. The two
 *   tests are the ones the payment receipt already uses
 *   (src/services/financial/payment-receipt.service.ts::resolveChannelConfig).
 * - **A link never carries "localhost".** `getFrontendBaseUrl()` falls back to http://localhost:3000
 *   and env-validation only RECOMMENDS `FRONTEND_URL`; that is tolerable for an e-mail to ourselves
 *   and not for a message to a stranger's phone. So this path has its own named helper,
 *   `getReservationLinkUrl` (the shape of `getInvitationUrl`), with no fallback, and
 *   `reservationLinkUrlOff` says why when the variable is unset; the service refuses on it.
 * - **Only a message the provider accepted counts as sent.** SMS: the row came back SENT. WhatsApp:
 *   the send returned success. Anything else is `accepted: false` with the provider's reason.
 * - **The person gets the link; the log gets a marker** (the owner, 18 November 2026, 20:15 section
 *   2.1: "Nobody needs to read a one-time URL back out of a log"). Both senders persist the body, and
 *   staff read and search those rows, so each is ASKED here (`redactInLog`) to keep
 *   `RESERVATION_LINK_LOG_MARKER` where the token was. The provider is handed the real body. `send`
 *   takes the token as a required field so that no caller can send a link without saying what must
 *   not be kept. Rows written before this change keep their tokens: nothing here cleans history.
 *
 * It is a separate file from the service so the service's rules can be tested with a stand-in and
 * the route tests can run this real one over fake senders.
 */
import { SmsMessageSource, type Prisma } from "@prisma/client";
import { isSmsCryptoConfigured } from "@/utils/sms-credentials-crypto";
import { sendSmsLogged } from "@/services/sms/sms-outbound.service";
import { sendWhatsAppLogged } from "@/services/messaging/logged-send";
import { redactForLog } from "@/services/messaging/log-redaction";

export const LINK_CHANNELS = ["SMS", "WHATSAPP"] as const;
export type LinkChannel = (typeof LINK_CHANNELS)[number];

/** What the message logs name the link by (an opaque type and id, as every other sender passes). */
export const RELATED_ENTITY_RESERVATION_LINK = "RESERVATION_LINK";

/**
 * What a message log keeps where a link's token was. The rest of the URL stays, so the stored message
 * still reads as a sentence and a person reading the log can see that a link was sent here:
 * ".../reservation-link/[one-time link, not kept in this log]".
 */
export const RESERVATION_LINK_LOG_MARKER = "[one-time link, not kept in this log]";

/** Any text that may be stored or shown to staff, with the token replaced by the marker. */
export const withoutLinkToken = (text: string, token: string): string => redactForLog(text, [{ value: token, marker: RESERVATION_LINK_LOG_MARKER }]);

type Db = Prisma.TransactionClient;

const LOOPBACK = /^https?:\/\/(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:|\/|$)/i;

/** Null when this server knows its public web address; otherwise why a link cannot be built. */
export function reservationLinkUrlOff(): string | null {
  const base = (process.env.FRONTEND_URL ?? "").trim();
  if (!base) return "FRONTEND_URL is not set, so the link would point at localhost";
  if (process.env.NODE_ENV === "production" && LOOPBACK.test(base)) return "FRONTEND_URL points at this machine (localhost)";
  return null;
}

/** Where a link's token is opened. The token is in the path, so this URL is the secret. No fallback. */
export function getReservationLinkUrl(token: string): string {
  const off = reservationLinkUrlOff();
  if (off) throw new Error(off);
  return `${(process.env.FRONTEND_URL ?? "").trim().replace(/\/$/, "")}/reservation-link/${token}`;
}

export interface LinkDelivery {
  /** Null when the channel is on for the Company; otherwise why it is off, in a few plain words. */
  channelOff(db: Db, companyId: string, channel: LinkChannel): Promise<string | null>;
  /** Null when a link can be built; otherwise why not. Asked before any row is written. */
  linkUrlOff(): string | null;
  /**
   * `body` is what the person receives, with the real link in it. `token` is the secret inside it:
   * what the message logs must NOT keep. Required, so a link cannot be sent without naming it.
   */
  send(input: { companyId: string; channel: LinkChannel; to: string; body: string; token: string; byUserId: string; linkId: string }): Promise<{ accepted: true } | { accepted: false; reason: string }>;
  /** Where the page for a token is. The token is in the path, so this URL is the secret. */
  linkUrl(token: string): string;
}

export const defaultLinkDelivery: LinkDelivery = {
  async channelOff(db, companyId, channel) {
    if (channel === "SMS") {
      if (!isSmsCryptoConfigured()) return "SMS is not set up on this server";
      const settings = await db.companySmsSettings.findUnique({ where: { companyId }, select: { apiPasswordEncrypted: true } });
      return settings?.apiPasswordEncrypted ? null : "SMS is not configured";
    }
    const settings = await db.companyWhatsAppSettings.findUnique({ where: { companyId }, select: { webStatus: true, enabled: true } });
    if (!settings) return "WhatsApp is not connected";
    if (settings.enabled === false) return "WhatsApp is switched off";
    return settings.webStatus === "ready" ? null : "WhatsApp is not connected";
  },

  async send(input) {
    const redactInLog = [{ value: input.token, marker: RESERVATION_LINK_LOG_MARKER }];
    if (input.channel === "SMS") {
      const out = await sendSmsLogged({
        companyId: input.companyId,
        createdById: input.byUserId,
        toPhoneRaw: input.to,
        body: input.body,
        source: SmsMessageSource.MANUAL_NOTIFICATION,
        relatedEntityType: RELATED_ENTITY_RESERVATION_LINK,
        relatedEntityId: input.linkId,
        redactInLog,
      });
      return out.status === "SENT" ? { accepted: true } : { accepted: false, reason: out.failureReason ?? `the message is ${out.status}` };
    }
    const out = await sendWhatsAppLogged({
      companyId: input.companyId,
      sentById: input.byUserId,
      scope: { type: "company", companyId: input.companyId },
      to: input.to,
      body: input.body,
      relatedType: RELATED_ENTITY_RESERVATION_LINK,
      relatedId: input.linkId,
      redactInLog,
    });
    return out.success ? { accepted: true } : { accepted: false, reason: out.error };
  },

  linkUrlOff: reservationLinkUrlOff,
  linkUrl: getReservationLinkUrl,
};
