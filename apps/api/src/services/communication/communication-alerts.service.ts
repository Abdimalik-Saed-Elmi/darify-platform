import {
  LeaseStatus,
  LeaseTenantRole,
  RentScheduleStatus,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import { visibleSmsWhere } from "@/services/sms/sms-visible-messages";

export type CommunicationAlertItem = {
  id: string;
  severity: "info" | "warning" | "critical";
  title: string;
  detail: string;
  metric?: number;
};

const FAILURE_SPIKE_MIN = 5;

export async function getCommunicationAlertsForCompany(
  companyId: string,
): Promise<{ alerts: CommunicationAlertItem[] }> {
  const alerts: CommunicationAlertItem[] = [];
  const now = new Date();
  const periodDays = 7;

  const curEnd = now;
  const curStart = new Date(now);
  curStart.setDate(curStart.getDate() - periodDays);
  const prevEnd = new Date(curStart);
  const prevStart = new Date(curStart);
  prevStart.setDate(prevStart.getDate() - periodDays);

  const { messages: visible } = await visibleSmsWhere(companyId);
  const [curFail, curDeliv, prevFail, prevDeliv] = await Promise.all([
    prisma.smsMessage.count({
      where: {
        ...visible,
        createdAt: { gte: curStart, lte: curEnd },
        status: "FAILED",
      },
    }),
    prisma.smsMessage.count({
      where: {
        ...visible,
        createdAt: { gte: curStart, lte: curEnd },
        status: "DELIVERED",
      },
    }),
    prisma.smsMessage.count({
      where: {
        ...visible,
        createdAt: { gte: prevStart, lt: prevEnd },
        status: "FAILED",
      },
    }),
    prisma.smsMessage.count({
      where: {
        ...visible,
        createdAt: { gte: prevStart, lt: prevEnd },
        status: "DELIVERED",
      },
    }),
  ]);

  const curTerm = curFail + curDeliv;
  const prevTerm = prevFail + prevDeliv;
  const curRate = curTerm > 0 ? curFail / curTerm : null;
  const prevRate = prevTerm > 0 ? prevFail / prevTerm : null;

  if (
    curRate != null &&
    prevRate != null &&
    curFail >= FAILURE_SPIKE_MIN &&
    curRate >= prevRate + 0.07
  ) {
    alerts.push({
      id: "sms-failure-rate-spike",
      severity: "warning",
      title: "SMS failure rate rose vs prior week",
      detail:
        "Compared to the previous 7-day window, a larger share of SMS deliveries ended in failure.",
      metric: Math.round(curRate * 1000) / 10,
    });
  }

  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);

  const overdueNoSmsPath = await prisma.rentSchedule.count({
    where: {
      companyId,
      isDeleted: false,
      status: {
        in: [
          RentScheduleStatus.PENDING,
          RentScheduleStatus.PARTIALLY_PAID,
          RentScheduleStatus.OVERDUE,
        ],
      },
      dueDate: { lt: todayStart },
      lease: {
        isDeleted: false,
        status: LeaseStatus.ACTIVE,
        tenants: {
          some: {
            isDeleted: false,
            isActive: true,
            role: LeaseTenantRole.PRIMARY,
            tenant: {
              isDeleted: false,
              AND: [
                {
                  OR: [{ contactPhone: null }, { contactPhone: "" }],
                },
                {
                  OR: [
                    { userId: null },
                    { user: { OR: [{ phone: null }, { phone: "" }] } },
                  ],
                },
              ],
            },
          },
        },
      },
    },
  });

  if (overdueNoSmsPath > 0) {
    alerts.push({
      id: "overdue-no-phone",
      severity: overdueNoSmsPath >= 15 ? "critical" : "warning",
      title: "Overdue rent schedules with no SMS-capable phone",
      detail:
        "Primary tenants on overdue schedules have neither user phone nor tenant contact phone.",
      metric: overdueNoSmsPath,
    });
  }

  const smsSettings = await prisma.companySmsSettings.findUnique({
    where: { companyId },
    select: { lastVerifiedAt: true },
  });

  if (smsSettings?.lastVerifiedAt) {
    const ageMs = now.getTime() - smsSettings.lastVerifiedAt.getTime();
    const ageDays = ageMs / (86400000);
    if (ageDays > 90) {
      alerts.push({
        id: "sms-credentials-stale",
        severity: "info",
        title: "Hormuud credentials not verified recently",
        detail:
          "Consider re-testing SMS credentials in company settings if delivery issues appear.",
        metric: Math.round(ageDays),
      });
    }
  }

  return { alerts };
}

export async function getCommunicationMonitorSnapshot(
  companyId: string,
  limit = 20,
) {
  const take = Math.min(Math.max(limit, 5), 50);
  const visible = await visibleSmsWhere(companyId);
  const [recent, failures, batches] = await Promise.all([
    prisma.smsMessage.findMany({
      where: visible.messages,
      orderBy: { createdAt: "desc" },
      take,
      select: {
        id: true,
        toPhone: true,
        status: true,
        createdAt: true,
        failureReason: true,
        buildingId: true,
        batchId: true,
        source: true,
      },
    }),
    prisma.smsMessage.findMany({
      where: { ...visible.messages, status: "FAILED" },
      orderBy: { createdAt: "desc" },
      take: Math.min(8, take),
      select: {
        id: true,
        toPhone: true,
        failureReason: true,
        createdAt: true,
      },
    }),
    prisma.smsBatch.findMany({
      where: visible.batches,
      orderBy: { createdAt: "desc" },
      take: 6,
      select: {
        id: true,
        recipientCount: true,
        recipientScope: true,
        buildingId: true,
        createdAt: true,
        _count: { select: { messages: { where: visible.messages } } },
      },
    }),
  ]);

  return {
    recent: recent.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
    })),
    recentFailures: failures.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
    })),
    recentBatches: batches.map((b) => ({
      id: b.id,
      recipientCount: b.recipientCount,
      recipientScope: b.recipientScope,
      buildingId: b.buildingId,
      messageRows: b._count.messages,
      createdAt: b.createdAt.toISOString(),
    })),
  };
}
