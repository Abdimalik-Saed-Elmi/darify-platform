import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { managerScopedSmsBatchWhere, managerScopedSmsWhere } from "@/services/sms/sms-manager-scope";
import { visibleSmsWhere } from "@/services/sms/sms-visible-messages";

export type SmsTimelineBucket = {
  date: string;
  total: number;
  delivered: number;
  failed: number;
};

export type SmsCounts = {
  total: number;
  delivered: number;
  failed: number;
  pendingOrSent: number;
};

function deliveryRatePct(delivered: number, failed: number): number | null {
  const terminal = delivered + failed;
  return terminal > 0 ? Math.round((delivered / terminal) * 1000) / 10 : null;
}

export async function getSmsCountsForRange(
  companyId: string,
  from: Date,
  to: Date,
  extraWhere: Prisma.SmsMessageWhereInput = {},
): Promise<SmsCounts> {
  const base: Prisma.SmsMessageWhereInput = {
    companyId,
    createdAt: { gte: from, lte: to },
    ...extraWhere,
  };

  const [total, delivered, failed, pendingOrSent] = await Promise.all([
    prisma.smsMessage.count({ where: base }),
    prisma.smsMessage.count({
      where: { ...base, status: "DELIVERED" },
    }),
    prisma.smsMessage.count({
      where: { ...base, status: "FAILED" },
    }),
    prisma.smsMessage.count({
      where: {
        ...base,
        status: { in: ["PENDING", "SENT"] },
      },
    }),
  ]);

  return { total, delivered, failed, pendingOrSent };
}

/** Daily buckets from `from` through `to` (inclusive, UTC date keys). */
export function buildSmsTimelineBuckets(
  from: Date,
  to: Date,
): Map<string, SmsTimelineBucket> {
  const map = new Map<string, SmsTimelineBucket>();
  const cursor = new Date(from);
  cursor.setUTCHours(0, 0, 0, 0);
  const end = new Date(to);
  end.setUTCHours(23, 59, 59, 999);
  while (cursor <= end) {
    const key = cursor.toISOString().slice(0, 10);
    map.set(key, { date: key, total: 0, delivered: 0, failed: 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return map;
}

export async function fillSmsTimelineFromMessages(
  companyId: string,
  from: Date,
  to: Date,
  timelineMap: Map<string, SmsTimelineBucket>,
  extraWhere: Prisma.SmsMessageWhereInput = {},
): Promise<void> {
  const rows = await prisma.smsMessage.findMany({
    where: {
      companyId,
      createdAt: { gte: from, lte: to },
      ...extraWhere,
    },
    select: { createdAt: true, status: true },
    orderBy: { createdAt: "asc" },
  });

  for (const m of rows) {
    const key = m.createdAt.toISOString().slice(0, 10);
    const bucket = timelineMap.get(key);
    if (!bucket) continue;
    bucket.total++;
    if (m.status === "DELIVERED") bucket.delivered++;
    if (m.status === "FAILED") bucket.failed++;
  }
}

export async function getSmsAnalyticsPayload(
  companyId: string,
  days: number,
  extraWhere: Prisma.SmsMessageWhereInput = {},
  batchWhere: Prisma.SmsBatchWhereInput = {},
): Promise<{
  rangeDays: number;
  total: number;
  delivered: number;
  failed: number;
  pendingOrSent: number;
  deliveryRatePct: number | null;
  timeline: SmsTimelineBucket[];
  recentBatches: Array<{
    id: string;
    recipientCount: number;
    recipientScope: string;
    createdAt: Date;
  }>;
}> {
  const since = new Date();
  since.setDate(since.getDate() - (days - 1));
  since.setHours(0, 0, 0, 0);
  const until = new Date();
  until.setHours(23, 59, 59, 999);

  const visible = await visibleSmsWhere(companyId);
  const messageWhere: Prisma.SmsMessageWhereInput = { AND: [extraWhere, visible.messages] };

  const [counts, recentMessages, recentBatches] = await Promise.all([
    getSmsCountsForRange(companyId, since, until, messageWhere),
    prisma.smsMessage.findMany({
      where: {
        companyId,
        createdAt: { gte: since, lte: until },
        ...messageWhere,
      },
      select: { createdAt: true, status: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.smsBatch.findMany({
      where: {
        companyId,
        createdAt: { gte: since, lte: until },
        AND: [batchWhere, visible.batches],
      },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        recipientCount: true,
        recipientScope: true,
        createdAt: true,
      },
    }),
  ]);

  const timelineMap = buildSmsTimelineBuckets(since, until);
  for (const m of recentMessages) {
    const key = m.createdAt.toISOString().slice(0, 10);
    const bucket = timelineMap.get(key);
    if (!bucket) continue;
    bucket.total++;
    if (m.status === "DELIVERED") bucket.delivered++;
    if (m.status === "FAILED") bucket.failed++;
  }

  const rate = deliveryRatePct(counts.delivered, counts.failed);

  return {
    rangeDays: days,
    ...counts,
    deliveryRatePct: rate,
    timeline: [...timelineMap.values()],
    recentBatches,
  };
}

export async function getDashboardCommunicationSnapshot(
  companyId: string,
  opts?: { managerBuildingIds?: string[]; everyModule?: boolean },
): Promise<{
  today: SmsCounts & { deliveryRatePct: number | null };
  monthToDate: SmsCounts & { deliveryRatePct: number | null };
  recentBatches: Array<{
    id: string;
    recipientCount: number;
    recipientScope: string;
    buildingId: string | null;
    createdAt: string;
    createdByName: string | null;
  }>;
  recentFailures: Array<{
    id: string;
    toPhone: string;
    failureReason: string | null;
    createdAt: string;
    buildingId: string | null;
  }>;
}> {
  const mgrRaw = opts?.managerBuildingIds?.filter(Boolean) ?? [];
  const visible = opts?.everyModule ? { messages: { companyId }, batches: { companyId } } : await visibleSmsWhere(companyId);
  const messageWhere: Prisma.SmsMessageWhereInput = {
    AND: [mgrRaw.length > 0 ? managerScopedSmsWhere(mgrRaw) : {}, visible.messages],
  };
  const batchWhere: Prisma.SmsBatchWhereInput = {
    AND: [mgrRaw.length > 0 ? managerScopedSmsBatchWhere(companyId, mgrRaw) : {}, visible.batches],
  };

  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date(now);
  todayEnd.setHours(23, 59, 59, 999);

  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0),
  );
  const monthEnd = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth() + 1,
      0,
      23,
      59,
      59,
      999,
    ),
  );

  const scopedFailureWhere: Prisma.SmsMessageWhereInput = {
    companyId,
    status: "FAILED",
    ...messageWhere,
  };

  const [todayCounts, mtdCounts, recentBatches, recentFailures] =
    await Promise.all([
      getSmsCountsForRange(
        companyId,
        todayStart,
        todayEnd,
        messageWhere,
      ),
      getSmsCountsForRange(
        companyId,
        monthStart,
        monthEnd,
        messageWhere,
      ),
      prisma.smsBatch.findMany({
        where: batchWhere,
        orderBy: { createdAt: "desc" },
        take: 6,
        select: {
          id: true,
          recipientCount: true,
          recipientScope: true,
          buildingId: true,
          createdAt: true,
          createdBy: { select: { name: true } },
        },
      }),
      prisma.smsMessage.findMany({
        where: scopedFailureWhere,
        orderBy: { createdAt: "desc" },
        take: 6,
        select: {
          id: true,
          toPhone: true,
          failureReason: true,
          createdAt: true,
          buildingId: true,
        },
      }),
    ]);

  return {
    today: {
      ...todayCounts,
      deliveryRatePct: deliveryRatePct(
        todayCounts.delivered,
        todayCounts.failed,
      ),
    },
    monthToDate: {
      ...mtdCounts,
      deliveryRatePct: deliveryRatePct(
        mtdCounts.delivered,
        mtdCounts.failed,
      ),
    },
    recentBatches: recentBatches.map((b) => ({
      id: b.id,
      recipientCount: b.recipientCount,
      recipientScope: b.recipientScope,
      buildingId: b.buildingId ?? null,
      createdAt: b.createdAt.toISOString(),
      createdByName: b.createdBy?.name ?? null,
    })),
    recentFailures: recentFailures.map((f) => ({
      id: f.id,
      toPhone: f.toPhone,
      failureReason: f.failureReason,
      createdAt: f.createdAt.toISOString(),
      buildingId: f.buildingId ?? null,
    })),
  };
}
