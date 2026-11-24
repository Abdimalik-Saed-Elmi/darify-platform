import {
  LeaseTenantRole,
  NotificationChannel,
  NotificationDeliveryStatus,
  OutboundMessageChannel,
  OutboundMessageStatus,
  SmsMessageSource,
  UserRole,
  type NotificationType,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getOrCreateCompanySettings } from "@/utils/company-settings";
import { isSmsCryptoConfigured } from "@/utils/sms-credentials-crypto";
import {
  isCompanyEmailConfigured,
  resolveCompanyResendConfig,
} from "@/services/integration/company-email";
import { sendSmsLogged } from "@/services/sms/sms-outbound.service";
import { sendEmailLogged } from "@/services/messaging/logged-send";
import { recordOutboundMessage } from "@/services/messaging/outbound-message-record";
import { resolveSmsActorUserId } from "@/services/messaging/sms-actor";
import {
  deliveredKey,
  planAutomatedSends,
  type AutomatedChannel,
  type AutomatedRecipient,
} from "@/services/messaging/automated-message-plan";

/**
 * Automated Messages (Reminders and staff alerts) sent by jobs and domain
 * events. Channels follow the Company's Automation settings (email / SMS
 * toggles) and only go out when that channel's integration is configured.
 * Every send is logged as an `OutboundMessage`; `NotificationDelivery` rows
 * are the dedupe ledger so a job re-run never repeats a Message.
 */

export type AutomatedChannels = { email: boolean; sms: boolean };

export async function resolveAutomatedChannels(
  companyId: string,
): Promise<AutomatedChannels> {
  const settings = await getOrCreateCompanySettings(companyId);
  const email =
    settings.emailChannelEnabled && isCompanyEmailConfigured(settings);
  let sms = false;
  if (settings.smsChannelEnabled && isSmsCryptoConfigured()) {
    const smsSettings = await prisma.companySmsSettings.findUnique({
      where: { companyId },
      select: { apiPasswordEncrypted: true },
    });
    sms = Boolean(smsSettings?.apiPasswordEncrypted);
  }
  return { email, sms };
}

/** Dedupe keys already attempted (sent or failed) for this company. */
export async function loadAttemptedSends(
  companyId: string,
  dedupeKeys: string[],
): Promise<Set<string>> {
  const unique = [...new Set(dedupeKeys)];
  if (!unique.length) return new Set();
  const rows = await prisma.notificationDelivery.findMany({
    where: { companyId, dedupeKey: { in: unique } },
    select: { channel: true, dedupeKey: true },
  });
  return new Set(
    rows
      .filter((r) => r.channel === "EMAIL" || r.channel === "SMS")
      .map((r) => deliveredKey(r.channel as AutomatedChannel, r.dedupeKey)),
  );
}

export async function recordAutomatedAttempt(input: {
  companyId: string;
  channel: AutomatedChannel;
  dedupeKey: string;
  success: boolean;
  error?: string | null;
  userId?: string | null;
}): Promise<void> {
  const status = input.success
    ? NotificationDeliveryStatus.SENT
    : NotificationDeliveryStatus.FAILED;
  const channel =
    input.channel === "EMAIL" ? NotificationChannel.EMAIL : NotificationChannel.SMS;
  try {
    await prisma.notificationDelivery.upsert({
      where: {
        companyId_dedupeKey_channel: {
          companyId: input.companyId,
          dedupeKey: input.dedupeKey,
          channel,
        },
      },
      create: {
        companyId: input.companyId,
        userId: input.userId ?? undefined,
        channel,
        status,
        dedupeKey: input.dedupeKey,
        error: input.error ?? undefined,
        sentAt: input.success ? new Date() : undefined,
      },
      update: {
        status,
        error: input.error ?? null,
        sentAt: input.success ? new Date() : undefined,
      },
    });
  } catch (err) {
    logger.warn("recordAutomatedAttempt failed (non-fatal)", {
      dedupeKey: input.dedupeKey,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export type AutomatedMessageRecipient = AutomatedRecipient & {
  userId?: string | null;
};

export type SendAutomatedMessageInput = {
  companyId: string;
  recipients: AutomatedMessageRecipient[];
  subject: string;
  body: string;
  relatedType?: string | null;
  relatedId?: string | null;
  /** Dedupe key per recipient (see `recipientKey`). */
  dedupeKey: (recipientKey: string) => string;
  /** SMS audit tag. */
  notificationType?: NotificationType;
};

/**
 * Send one plain-text Message to each recipient on every enabled channel
 * they have a contact for. Never throws on a send failure.
 */
export async function sendAutomatedMessage(
  input: SendAutomatedMessageInput,
): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  if (!input.recipients.length) return { sent, failed };

  const channels = await resolveAutomatedChannels(input.companyId);
  if (!channels.email && !channels.sms) return { sent, failed };

  const alreadySent = await loadAttemptedSends(
    input.companyId,
    input.recipients.map((r) => input.dedupeKey(r.key)),
  );
  const plan = planAutomatedSends({
    recipients: input.recipients,
    channels,
    dedupeKey: input.dedupeKey,
    alreadySent,
  });
  if (!plan.length) return { sent, failed };

  const userIdByKey = new Map(
    input.recipients.map((r) => [r.key, r.userId ?? null]),
  );
  const smsActorId = plan.some((p) => p.channel === "SMS")
    ? await resolveSmsActorUserId(input.companyId)
    : undefined;
  const emailConfig = plan.some((p) => p.channel === "EMAIL")
    ? await resolveCompanyResendConfig(input.companyId)
    : null;

  for (const p of plan) {
    let result: { success: boolean; error?: string };
    if (p.channel === "EMAIL") {
      result = await sendEmailLogged({
        companyId: input.companyId,
        config: emailConfig,
        to: p.to,
        subject: input.subject,
        html: `<div style="font-family:Inter,sans-serif;line-height:1.6;color:#334155"><p>${escapeHtml(input.body).replace(/\n/g, "<br/>")}</p></div>`,
        text: input.body,
        relatedType: input.relatedType,
        relatedId: input.relatedId,
      });
    } else {
      result = await sendAutomatedSms({
        companyId: input.companyId,
        createdById: smsActorId,
        to: p.to,
        body: input.body,
        relatedType: input.relatedType,
        relatedId: input.relatedId,
        notificationType: input.notificationType,
      });
    }
    await recordAutomatedAttempt({
      companyId: input.companyId,
      channel: p.channel,
      dedupeKey: p.dedupeKey,
      success: result.success,
      error: result.success ? null : result.error,
      userId: userIdByKey.get(p.recipientKey),
    });
    if (result.success) sent++;
    else failed++;
  }
  return { sent, failed };
}

async function sendAutomatedSms(input: {
  companyId: string;
  createdById?: string;
  to: string;
  body: string;
  relatedType?: string | null;
  relatedId?: string | null;
  notificationType?: NotificationType;
}): Promise<{ success: boolean; error?: string }> {
  if (!input.createdById) {
    const error = "No admin user available to send SMS";
    void recordOutboundMessage({
      companyId: input.companyId,
      channel: OutboundMessageChannel.SMS,
      to: input.to,
      body: input.body,
      status: OutboundMessageStatus.FAILED,
      error,
      relatedType: input.relatedType,
      relatedId: input.relatedId,
    });
    return { success: false, error };
  }
  try {
    const r = await sendSmsLogged({
      companyId: input.companyId,
      createdById: input.createdById,
      toPhoneRaw: input.to,
      body: input.body,
      source: SmsMessageSource.AUTOMATION,
      notificationType: input.notificationType,
      relatedEntityType: input.relatedType,
      relatedEntityId: input.relatedId,
    });
    return r.status === "FAILED"
      ? { success: false, error: r.failureReason ?? "SMS send failed" }
      : { success: true };
  } catch (err) {
    // Thrown before any provider call (invalid phone, not configured).
    const error = err instanceof Error ? err.message : String(err);
    void recordOutboundMessage({
      companyId: input.companyId,
      sentById: input.createdById,
      channel: OutboundMessageChannel.SMS,
      to: input.to,
      body: input.body,
      status: OutboundMessageStatus.FAILED,
      error,
      relatedType: input.relatedType,
      relatedId: input.relatedId,
    });
    return { success: false, error };
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ---------------------------------------------------------------- recipients

/** Staff users (by id) with their login email / phone. */
export async function resolveUserRecipients(
  companyId: string,
  userIds: string[],
): Promise<AutomatedMessageRecipient[]> {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return [];
  const users = await prisma.user.findMany({
    where: {
      id: { in: ids },
      companyId,
      isDeleted: false,
      isActive: true,
      role: { not: UserRole.GLOBAL_ADMIN },
    },
    select: { id: true, email: true, phone: true },
  });
  return users.map((u) => ({
    key: u.id,
    userId: u.id,
    email: u.email,
    phone: u.phone,
  }));
}

export async function resolveCompanyAdminUserIds(
  companyId: string,
): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: { companyId, isDeleted: false, isActive: true, role: UserRole.ADMIN },
    select: { id: true },
  });
  return users.map((u) => u.id);
}

/** Company admins + the Building Managers assigned to the building. */
export async function resolveBuildingStaffUserIds(
  companyId: string,
  buildingId: string,
): Promise<string[]> {
  const [admins, managers] = await Promise.all([
    resolveCompanyAdminUserIds(companyId),
    prisma.staffAssignment.findMany({
      where: {
        buildingId,
        role: "MANAGER",
        isDeleted: false,
        isActive: true,
        user: { isDeleted: false, isActive: true, role: UserRole.MANAGER },
      },
      select: { userId: true },
    }),
  ]);
  return [...new Set([...admins, ...managers.map((m) => m.userId)])];
}

/** The Primary Tenant of a Lease, reached at their contact phone / email. */
export async function resolveLeasePrimaryTenantRecipient(
  leaseId: string,
): Promise<AutomatedMessageRecipient | null> {
  const row = await prisma.leaseTenant.findFirst({
    where: {
      leaseId,
      isDeleted: false,
      isActive: true,
      role: LeaseTenantRole.PRIMARY,
      tenant: { isDeleted: false, isActive: true },
    },
    select: {
      tenant: {
        select: {
          id: true,
          contactEmail: true,
          contactPhone: true,
          user: { select: { id: true, email: true, phone: true } },
        },
      },
    },
  });
  if (!row) return null;
  const t = row.tenant;
  return {
    key: `tenant:${t.id}`,
    userId: t.user?.id ?? null,
    email: t.contactEmail?.trim() || t.user?.email || null,
    phone: t.contactPhone?.trim() || t.user?.phone || null,
  };
}
