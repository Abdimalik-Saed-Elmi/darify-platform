import type { Prisma } from "@prisma/client";
import {
  FinancialPaymentStatus,
  SmsOutboundStatus,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import { RELATED_ENTITY_INVOICE } from "@/constants/notification-entities";
import {
  buildSmsTimelineBuckets,
  type SmsCounts,
} from "@/services/sms/sms-analytics.service";
import { visibleSmsWhere } from "@/services/sms/sms-visible-messages";

export type CommunicationSmsFilters = {
  /** The one Building asked for, or a manager's Buildings; not given, the whole Company. */
  buildingIds?: string[];
  status?: SmsOutboundStatus;
  batchId?: string;
};

function terminalDeliveryRate(delivered: number, failed: number): number | null {
  const t = delivered + failed;
  return t > 0 ? Math.round((delivered / t) * 1000) / 10 : null;
}

export async function smsCommunicationWhere(
  companyId: string,
  from: Date,
  to: Date,
  filters: CommunicationSmsFilters,
): Promise<Prisma.SmsMessageWhereInput> {
  const parts: Prisma.SmsMessageWhereInput[] = [
    (await visibleSmsWhere(companyId)).messages,
    { createdAt: { gte: from, lte: to } },
  ];
  if (filters.buildingIds) {
    parts.push({
      OR: [
        { buildingId: { in: filters.buildingIds } },
        { batch: { buildingId: { in: filters.buildingIds } } },
      ],
    });
  }
  if (filters.status) parts.push({ status: filters.status });
  if (filters.batchId) parts.push({ batchId: filters.batchId });
  return { AND: parts };
}

async function smsCountsForWhere(
  where: Prisma.SmsMessageWhereInput,
): Promise<SmsCounts> {
  const [total, delivered, failed, pendingOrSent] = await Promise.all([
    prisma.smsMessage.count({ where }),
    prisma.smsMessage.count({
      where: { AND: [where, { status: SmsOutboundStatus.DELIVERED }] },
    }),
    prisma.smsMessage.count({
      where: { AND: [where, { status: SmsOutboundStatus.FAILED }] },
    }),
    prisma.smsMessage.count({
      where: {
        AND: [
          where,
          { status: { in: [SmsOutboundStatus.PENDING, SmsOutboundStatus.SENT] } },
        ],
      },
    }),
  ]);
  return { total, delivered, failed, pendingOrSent };
}

export async function getSmsDeliveryOverviewReport(
  companyId: string,
  range: { from: Date; to: Date },
  filters: CommunicationSmsFilters,
) {
  const where = await smsCommunicationWhere(companyId, range.from, range.to, filters);
  const [counts, rows] = await Promise.all([
    smsCountsForWhere(where),
    prisma.smsMessage.findMany({
      where,
      select: { createdAt: true, status: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const timelineMap = buildSmsTimelineBuckets(range.from, range.to);
  for (const m of rows) {
    const key = m.createdAt.toISOString().slice(0, 10);
    const bucket = timelineMap.get(key);
    if (!bucket) continue;
    bucket.total++;
    if (m.status === SmsOutboundStatus.DELIVERED) bucket.delivered++;
    if (m.status === SmsOutboundStatus.FAILED) bucket.failed++;
  }

  const donut = [
    { name: "Delivered", value: counts.delivered },
    { name: "Failed", value: counts.failed },
    { name: "In flight", value: counts.pendingOrSent },
  ];

  return {
    counts,
    deliveryRatePct: terminalDeliveryRate(counts.delivered, counts.failed),
    timeline: [...timelineMap.values()],
    donut,
  };
}

export async function listFailedSmsReportPage(input: {
  companyId: string;
  range: { from: Date; to: Date };
  filters: CommunicationSmsFilters;
  page: number;
  limit: number;
}) {
  const where = await smsCommunicationWhere(
    input.companyId,
    input.range.from,
    input.range.to,
    { ...input.filters, status: SmsOutboundStatus.FAILED },
  );

  const skip = (input.page - 1) * input.limit;
  const [rows, total] = await Promise.all([
    prisma.smsMessage.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: input.limit,
      select: {
        id: true,
        toPhone: true,
        failureReason: true,
        createdAt: true,
        batchId: true,
        buildingId: true,
        batch: { select: { id: true, recipientScope: true } },
        building: { select: { id: true, name: true } },
      },
    }),
    prisma.smsMessage.count({ where }),
  ]);

  return {
    rows: rows.map((r) => ({
      id: r.id,
      toPhone: r.toPhone,
      failureReason: r.failureReason,
      createdAt: r.createdAt.toISOString(),
      batchId: r.batchId,
      recipientScope: r.batch?.recipientScope ?? null,
      buildingId: r.buildingId,
      buildingName: r.building?.name ?? null,
    })),
    pagination: {
      page: input.page,
      limit: input.limit,
      total,
    },
  };
}

export async function getSmsByBuildingReport(
  companyId: string,
  range: { from: Date; to: Date },
  filters: CommunicationSmsFilters,
) {
  const where = await smsCommunicationWhere(
    companyId,
    range.from,
    range.to,
    filters,
  );

  const grouped = await prisma.smsMessage.groupBy({
    by: ["buildingId", "status"],
    where,
    _count: { _all: true },
  });

  const buildingIds = [
    ...new Set(
      grouped.map((g) => g.buildingId).filter((id): id is string => !!id),
    ),
  ];
  const buildings = buildingIds.length
    ? await prisma.building.findMany({
        where: { id: { in: buildingIds }, companyId, isDeleted: false },
        select: { id: true, name: true },
      })
    : [];
  const nameById = new Map(buildings.map((b) => [b.id, b.name]));

  type Agg = {
    buildingId: string | null;
    label: string;
    total: number;
    delivered: number;
    failed: number;
    pendingOrSent: number;
  };

  const map = new Map<string | null, Agg>();

  function bump(
    buildingId: string | null,
    status: SmsOutboundStatus,
    n: number,
  ) {
    const label =
      buildingId === null || buildingId === undefined
        ? "Unassigned / company-wide"
        : nameById.get(buildingId) ?? buildingId;
    let row = map.get(buildingId ?? null);
    if (!row) {
      row = {
        buildingId,
        label,
        total: 0,
        delivered: 0,
        failed: 0,
        pendingOrSent: 0,
      };
      map.set(buildingId ?? null, row);
    }
    row.total += n;
    if (status === SmsOutboundStatus.DELIVERED) row.delivered += n;
    else if (status === SmsOutboundStatus.FAILED) row.failed += n;
    else if (
      status === SmsOutboundStatus.PENDING ||
      status === SmsOutboundStatus.SENT
    )
      row.pendingOrSent += n;
  }

  for (const g of grouped) {
    bump(g.buildingId ?? null, g.status, g._count._all);
  }

  const rows = [...map.values()].sort((a, b) => b.total - a.total);

  return { rows };
}

export async function getRentReminderSmsEffectivenessReport(input: {
  companyId: string;
  range: { from: Date; to: Date };
  windowDays: number;
  buildingIds?: string[];
}) {
  const windowMs = input.windowDays * 86400000;

  // Reminders are logged as Messages about an Invoice; a Reminder "recovers"
  // when a Payment lands on that Invoice within the window.
  const messages = await prisma.outboundMessage.findMany({
    where: {
      companyId: input.companyId,
      channel: "SMS",
      relatedType: RELATED_ENTITY_INVOICE,
      relatedId: { not: null },
      createdAt: { gte: input.range.from, lte: input.range.to },
    },
    select: { id: true, createdAt: true, relatedId: true },
  });

  const invoiceIds = [...new Set(messages.map((m) => m.relatedId!))];
  const payments =
    invoiceIds.length > 0
      ? await prisma.financialPayment.findMany({
          where: {
            companyId: input.companyId,
            invoiceId: { in: invoiceIds },
            isDeleted: false,
            status: { not: FinancialPaymentStatus.REFUNDED },
          },
          select: { invoiceId: true, paidAt: true },
        })
      : [];
  const inScopeInvoices = input.buildingIds
    ? new Set(
        (
          await prisma.invoice.findMany({
            where: { id: { in: invoiceIds }, buildingId: { in: input.buildingIds } },
            select: { id: true },
          })
        ).map((i) => i.id),
      )
    : null;

  const paysByInvoice = new Map<string, Date[]>();
  for (const p of payments) {
    const arr = paysByInvoice.get(p.invoiceId!) ?? [];
    arr.push(p.paidAt);
    paysByInvoice.set(p.invoiceId!, arr);
  }

  const scoped = inScopeInvoices
    ? messages.filter((m) => inScopeInvoices.has(m.relatedId!))
    : messages;
  let recovered = 0;
  for (const m of scoped) {
    const t0 = m.createdAt.getTime();
    const t1 = t0 + windowMs;
    const pays = paysByInvoice.get(m.relatedId!) ?? [];
    if (pays.some((pt) => pt.getTime() >= t0 && pt.getTime() <= t1)) recovered++;
  }

  const remindersSent = scoped.length;
  const recoveryRatePct =
    remindersSent > 0 ? Math.round((recovered / remindersSent) * 1000) / 10 : null;

  return {
    remindersSent,
    recoveredWithinWindow: recovered,
    windowDays: input.windowDays,
    recoveryRatePct,
  };
}

export type SmsExportRow = {
  id: string;
  createdAt: string;
  toPhone: string;
  status: string;
  failureReason: string | null;
  buildingId: string | null;
  batchId: string | null;
  source: string | null;
  notificationType: string | null;
};

export function smsExportCsvHeader(): string {
  return [
    "id",
    "createdAt",
    "toPhone",
    "status",
    "failureReason",
    "buildingId",
    "batchId",
    "source",
    "notificationType",
  ].join(",");
}

export function smsExportCsvLine(row: SmsExportRow): string {
  const esc = (v: string | null | undefined) => {
    if (v == null || v === "") return "";
    const s = String(v);
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  return [
    esc(row.id),
    esc(row.createdAt),
    esc(row.toPhone),
    esc(row.status),
    esc(row.failureReason),
    esc(row.buildingId),
    esc(row.batchId),
    esc(row.source),
    esc(row.notificationType),
  ].join(",");
}

export async function* streamSmsExportRows(input: {
  companyId: string;
  range: { from: Date; to: Date };
  filters: CommunicationSmsFilters;
  batchSize?: number;
}): AsyncGenerator<SmsExportRow, void, unknown> {
  const where = await smsCommunicationWhere(
    input.companyId,
    input.range.from,
    input.range.to,
    input.filters,
  );
  const take = input.batchSize ?? 500;
  let cursor: string | undefined;

  for (;;) {
    const page = await prisma.smsMessage.findMany({
      where,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take,
      ...(cursor
        ? {
            skip: 1,
            cursor: { id: cursor },
          }
        : {}),
      select: {
        id: true,
        createdAt: true,
        toPhone: true,
        status: true,
        failureReason: true,
        buildingId: true,
        batchId: true,
        source: true,
        notificationType: true,
      },
    });
    if (!page.length) break;
    for (const r of page) {
      yield {
        id: r.id,
        createdAt: r.createdAt.toISOString(),
        toPhone: r.toPhone,
        status: r.status,
        failureReason: r.failureReason,
        buildingId: r.buildingId,
        batchId: r.batchId,
        source: r.source,
        notificationType: r.notificationType,
      };
    }
    cursor = page[page.length - 1]?.id;
    if (page.length < take) break;
  }
}
