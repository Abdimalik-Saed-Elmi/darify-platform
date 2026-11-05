import {
  PlatformPaymentMethod,
  PlatformPaymentStatus,
  PlatformPaymentType,
  PromoScope,
  type Prisma,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import { applyPromoDiscount, validatePromoForCompany } from "@/services/promo-code.service";

export type PlatformPaymentFilters = {
  page?: number;
  limit?: number;
  companyId?: string;
  type?: PlatformPaymentType;
  status?: PlatformPaymentStatus;
  method?: PlatformPaymentMethod;
  from?: Date;
  to?: Date;
};

export async function listPlatformPayments(filters: PlatformPaymentFilters) {
  const page = filters.page ?? 1;
  const limit = Math.min(filters.limit ?? 25, 100);
  const skip = (page - 1) * limit;

  const where: Prisma.PlatformPaymentWhereInput = {
    ...(filters.companyId ? { companyId: filters.companyId } : {}),
    ...(filters.type ? { type: filters.type } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.method ? { method: filters.method } : {}),
    ...(filters.from || filters.to
      ? {
          createdAt: {
            ...(filters.from ? { gte: filters.from } : {}),
            ...(filters.to ? { lte: filters.to } : {}),
          },
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.platformPayment.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        company: { select: { id: true, name: true, email: true } },
        promoCode: { select: { id: true, code: true } },
        membership: {
          select: { id: true, startDate: true, endDate: true, status: true },
        },
      },
    }),
    prisma.platformPayment.count({ where }),
  ]);

  return {
    items,
    pagination: {
      page,
      limit,
      totalItems: total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

export async function createPlatformPayment(input: {
  companyId: string;
  type: PlatformPaymentType;
  amount: number;
  method?: PlatformPaymentMethod;
  promoCodeId?: string;
  notes?: string;
  referenceId?: string;
  status?: PlatformPaymentStatus;
}) {
  let discountAmount = 0;
  let promoCodeId = input.promoCodeId;

  if (promoCodeId) {
    const preview = await applyPromoDiscount({
      promoCodeId,
      companyId: input.companyId,
      amount: input.amount,
    });
    discountAmount = preview.discountApplied;
  }

  const payment = await prisma.platformPayment.create({
    data: {
      companyId: input.companyId,
      type: input.type,
      amount: input.amount,
      discountAmount,
      promoCodeId,
      method: input.method ?? PlatformPaymentMethod.MANUAL,
      referenceId: input.referenceId,
      notes: input.notes,
      status: input.status ?? PlatformPaymentStatus.PENDING,
      completedAt:
        input.status === PlatformPaymentStatus.PAID ? new Date() : undefined,
    },
    include: {
      company: { select: { id: true, name: true } },
      promoCode: true,
    },
  });

  if (promoCodeId && discountAmount > 0) {
    await prisma.promoCodeUsage.create({
      data: {
        promoCodeId,
        companyId: input.companyId,
        paymentId: payment.id,
        discountApplied: discountAmount,
      },
    });
  }

  return payment;
}

export async function markPaymentPaid(paymentId: string, referenceId?: string) {
  return prisma.platformPayment.update({
    where: { id: paymentId },
    data: {
      status: PlatformPaymentStatus.PAID,
      completedAt: new Date(),
      ...(referenceId ? { referenceId } : {}),
    },
  });
}

export function paymentsToCsv(
  rows: Awaited<ReturnType<typeof listPlatformPayments>>["items"],
): string {
  const headers = [
    "ID",
    "Company",
    "Type",
    "Amount",
    "Discount",
    "Status",
    "Method",
    "Reference",
    "Promo Code",
    "Created At",
    "Completed At",
  ];

  const escape = (v: unknown) => {
    const s = v == null ? "" : String(v);
    if (s.includes(",") || s.includes('"') || s.includes("\n")) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const lines = [
    headers.join(","),
    ...rows.map((r) =>
      [
        r.id,
        r.company.name,
        r.type,
        r.amount,
        r.discountAmount,
        r.status,
        r.method,
        r.referenceId ?? "",
        r.promoCode?.code ?? "",
        r.createdAt.toISOString(),
        r.completedAt?.toISOString() ?? "",
      ]
        .map(escape)
        .join(","),
    ),
  ];

  return lines.join("\n");
}

export async function getSaasDashboardStats() {
  const now = new Date();
  const mtdStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  const [
    revenueMtdAgg,
    overdueCount,
    pendingCount,
    unassignedPlanCount,
    recentPayments,
    companiesByPlan,
  ] = await Promise.all([
    prisma.platformPayment.aggregate({
      where: {
        status: PlatformPaymentStatus.PAID,
        completedAt: { gte: mtdStart },
      },
      _sum: { amount: true },
      _count: true,
    }),
    prisma.platformPayment.count({
      where: {
        status: PlatformPaymentStatus.PENDING,
        createdAt: { lt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
      },
    }),
    prisma.platformPayment.count({
      where: { status: PlatformPaymentStatus.PENDING },
    }),
    prisma.company.count({
      where: { isDeleted: false, currentPlanId: null },
    }),
    prisma.platformPayment.findMany({
      take: 10,
      orderBy: { createdAt: "desc" },
      include: {
        company: { select: { id: true, name: true } },
      },
    }),
    prisma.company.groupBy({
      by: ["currentPlanId"],
      where: { isDeleted: false, currentPlanId: { not: null } },
      _count: { _all: true },
    }),
  ]);

  const planIds = companiesByPlan
    .map((g) => g.currentPlanId)
    .filter((id): id is string => Boolean(id));

  const plans = planIds.length
    ? await prisma.subscriptionPlan.findMany({
        where: { id: { in: planIds } },
        select: { id: true, name: true },
      })
    : [];

  const planNameById = new Map(plans.map((p) => [p.id, p.name]));

  return {
    platformRevenueMtd: revenueMtdAgg._sum.amount ?? 0,
    paidPaymentsMtd: revenueMtdAgg._count,
    overdueCount,
    pendingCount,
    recentPayments: recentPayments.map((p) => ({
      id: p.id,
      companyId: p.companyId,
      companyName: p.company.name,
      amount: p.amount,
      type: p.type,
      status: p.status,
      method: p.method,
      createdAt: p.createdAt,
    })),
    companiesByPlan: [
      ...companiesByPlan.map((g) => ({
        planId: g.currentPlanId,
        planName: g.currentPlanId
          ? planNameById.get(g.currentPlanId) ?? "Unknown"
          : "Unassigned",
        count: g._count._all,
      })),
      ...(unassignedPlanCount > 0
        ? [{ planId: null, planName: "Unassigned", count: unassignedPlanCount }]
        : []),
    ],
  };
}
