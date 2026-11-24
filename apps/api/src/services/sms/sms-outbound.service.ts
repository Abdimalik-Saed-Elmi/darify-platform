import type { Prisma } from "@prisma/client";
import {
  NotificationType,
  OutboundMessageChannel,
  OutboundMessageStatus,
  SmsMessageSource,
  SmsOutboundStatus,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { decryptSmsSecret, isSmsCryptoConfigured } from "@/utils/sms-credentials-crypto";
import {
  invalidateHormuudTokenCache,
  HormuudApiError,
  normalizeSmsPhone,
  sendHormuudSms,
} from "@/services/sms/hormuud.client";
import { resolveBuildingIdFromRelatedEntity } from "@/services/sms/sms-building-resolve.service";
import { recordOutboundMessage } from "@/services/messaging/outbound-message-record";
import { redactForLog, redactJsonForLog, type LogRedaction } from "@/services/messaging/log-redaction";

export type SendSmsLoggedInput = {
  companyId: string;
  /** When set, load Hormuud credentials from utility company SMS settings. */
  utilityCompanyId?: string;
  createdById: string;
  toPhoneRaw: string;
  body: string;
  batchId?: string | null;
  userId?: string | null;
  notificationId?: string | null;
  /** Denormalized when known (e.g. bulk batch targeting a building). */
  buildingId?: string | null;
  source?: SmsMessageSource | null;
  notificationType?: NotificationType | null;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  /** When true, do not mirror into OutboundMessage (compose path already owns the row). */
  skipOutboundMirror?: boolean;
  /**
   * Secrets in `body` that the log must not keep (src/services/messaging/log-redaction.ts). The
   * provider is still sent `body` as it is; the SmsMessage row, its OutboundMessage mirror, the
   * stored provider answer and the failure reason keep the marker instead. Unset: nothing changes.
   */
  redactInLog?: LogRedaction[] | null;
};

export type SendSmsLoggedResult = {
  smsMessageId: string;
  status: SmsOutboundStatus;
  providerMessageId: string | null;
  failureReason: string | null;
};

async function loadSmsAuth(
  companyId: string,
  utilityCompanyId?: string,
): Promise<{
  username: string;
  password: string;
  senderId: string;
} | null> {
  if (!isSmsCryptoConfigured()) {
    logger.warn("SMS_CREDENTIALS_KEY missing; skip Hormuud send");
    return null;
  }

  if (utilityCompanyId) {
    const settings = await prisma.utilityCompanySmsSettings.findUnique({
      where: { utilityCompanyId },
    });
    if (settings?.apiPasswordEncrypted) {
      const password = decryptSmsSecret(settings.apiPasswordEncrypted);
      return {
        username: settings.username,
        password,
        senderId: settings.senderId,
      };
    }
  }

  const settings = await prisma.companySmsSettings.findUnique({
    where: { companyId },
  });
  if (!settings?.apiPasswordEncrypted) {
    return null;
  }
  const password = decryptSmsSecret(settings.apiPasswordEncrypted);
  return {
    username: settings.username,
    password,
    senderId: settings.senderId,
  };
}

/**
 * Create SmsMessage, send via Hormuud, persist provider response.
 */
export async function sendSmsLogged(
  input: SendSmsLoggedInput,
): Promise<SendSmsLoggedResult> {
  const mobile = normalizeSmsPhone(input.toPhoneRaw);
  if (!mobile) {
    throw new Error("Invalid phone number");
  }

  const auth = await loadSmsAuth(input.companyId, input.utilityCompanyId);
  if (!auth) {
    throw new Error("SMS is not configured for this company");
  }

  // What the log keeps of the body. The same string as `input.body` unless the caller asked otherwise.
  const storedBody = redactForLog(input.body, input.redactInLog);

  let buildingId = input.buildingId ?? undefined;
  let source = input.source ?? undefined;
  let notificationType = input.notificationType ?? undefined;

  if (input.batchId) {
    const batch = await prisma.smsBatch.findFirst({
      where: { id: input.batchId, companyId: input.companyId },
      select: { buildingId: true },
    });
    if (batch?.buildingId) buildingId = batch.buildingId;
    source = source ?? SmsMessageSource.BULK;
  }

  if (!buildingId && (input.relatedEntityType || input.relatedEntityId)) {
    buildingId =
      (await resolveBuildingIdFromRelatedEntity(
        input.companyId,
        input.relatedEntityType,
        input.relatedEntityId,
      )) ?? undefined;
  }

  const row = await prisma.smsMessage.create({
    data: {
      companyId: input.companyId,
      createdById: input.createdById,
      batchId: input.batchId ?? undefined,
      userId: input.userId ?? undefined,
      notificationId: input.notificationId ?? undefined,
      buildingId,
      source,
      notificationType,
      toPhone: mobile,
      body: storedBody,
      senderId: auth.senderId,
      status: SmsOutboundStatus.PENDING,
      // ----- brief 9 SW ----- only when the sender names one (older rows never carry it)
      ...(input.relatedEntityType ? { relatedEntityType: input.relatedEntityType } : {}),
      // ----- end brief 9 SW -----
    },
  });

  try {
    const response = await sendHormuudSms({
      username: auth.username,
      password: auth.password,
      mobile,
      message: input.body,
      senderid: auth.senderId,
      refid: row.id,
    });

    const providerMessageId = response.Data?.MessageID ?? null;
    const providerResponse = redactJsonForLog(response, input.redactInLog) as unknown as Prisma.InputJsonValue;

    await prisma.smsMessage.update({
      where: { id: row.id },
      data: {
        status: SmsOutboundStatus.SENT,
        providerMessageId: providerMessageId ?? undefined,
        providerResponse,
        sentAt: new Date(),
      },
    });

    if (!input.skipOutboundMirror) {
      void recordOutboundMessage({
        companyId: input.companyId,
        sentById: input.createdById,
        channel: OutboundMessageChannel.SMS,
        to: mobile,
        body: storedBody,
        status: OutboundMessageStatus.SENT,
        providerMessageId,
        relatedType: input.relatedEntityType,
        relatedId: input.relatedEntityId,
      });
    }

    return {
      smsMessageId: row.id,
      status: SmsOutboundStatus.SENT,
      providerMessageId,
      failureReason: null,
    };
  } catch (err) {
    const failureReason = redactForLog(
      err instanceof Error ? err.message : String(err),
      input.redactInLog,
    );
    invalidateHormuudTokenCache(auth.username, auth.password);
    const providerResponse =
      err instanceof HormuudApiError && err.providerResponse
        ? (redactJsonForLog(err.providerResponse, input.redactInLog) as unknown as Prisma.InputJsonValue)
        : ({ error: failureReason } as Prisma.InputJsonValue);
    await prisma.smsMessage.update({
      where: { id: row.id },
      data: {
        status: SmsOutboundStatus.FAILED,
        failureReason,
        providerResponse,
      },
    });

    if (!input.skipOutboundMirror) {
      void recordOutboundMessage({
        companyId: input.companyId,
        sentById: input.createdById,
        channel: OutboundMessageChannel.SMS,
        to: mobile,
        body: storedBody,
        status: OutboundMessageStatus.FAILED,
        error: failureReason,
        relatedType: input.relatedEntityType,
        relatedId: input.relatedEntityId,
      });
    }

    return {
      smsMessageId: row.id,
      status: SmsOutboundStatus.FAILED,
      providerMessageId: null,
      failureReason,
    };
  }
}
