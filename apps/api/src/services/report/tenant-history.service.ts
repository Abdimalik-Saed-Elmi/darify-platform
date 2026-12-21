import { InvoiceStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import { unitPlaceNamer } from "@/utils/unit-place";
import { tenantMoneyInBuildings } from "@/utils/manager-scope";
import type { DateRange } from "./types";

export type TenantHistoryResult = {
  tenant: {
    id: string;
    displayName: string;
    contactEmail: string | null;
    contactPhone: string | null;
  };
  balance: number;
  totalInvoiced: number;
  totalPaid: number;
  leases: Array<{
    id: string;
    contractNumber: string | null;
    unit: string;
    building: string;
    startDate: string;
    endDate: string | null;
    rentAmount: number;
    status: string;
  }>;
  recentPayments: Array<{
    id: string;
    amount: number;
    paidAt: string;
    receiptNumber: string;
    paymentMethod: string;
    status: string;
  }>;
};

/** `managedBuildingIds` (a manager's request) keeps every row and every total to those Buildings. */
export async function getTenantHistoryReport(
  companyId: string,
  tenantId: string,
  range: DateRange,
  buildingId?: string,
  managedBuildingIds?: string[],
): Promise<TenantHistoryResult | null> {
  const tenant = await prisma.tenant.findFirst({
    where: { id: tenantId, companyId, isDeleted: false },
    select: {
      id: true,
      displayName: true,
      contactEmail: true,
      contactPhone: true,
    },
  });
  if (!tenant) return null;

  const managed = managedBuildingIds && (await tenantMoneyInBuildings(companyId, tenantId, managedBuildingIds));
  const buildingFilter = managedBuildingIds
    ? { unit: { buildingId: { in: managedBuildingIds } } }
    : buildingId
      ? { unit: { buildingId } }
      : {};
  const paymentFilter = managed ? { id: { in: managed.paymentIds } } : buildingId ? { unit: { buildingId } } : {};

  const [invoices, payments, leases, balanceAgg] = await Promise.all([
    prisma.invoice.aggregate({
      where: {
        companyId,
        tenantId,
        isDeleted: false,
        status: { not: InvoiceStatus.CANCELLED },
        invoiceDate: { gte: range.from, lte: range.to },
        ...(managed ? { id: { in: managed.invoiceIds } } : buildingId ? { buildingId } : {}),
      },
      _sum: { totalAmount: true },
    }),
    prisma.financialPayment.aggregate({
      where: {
        companyId,
        tenantId,
        isDeleted: false,
        paidAt: { gte: range.from, lte: range.to },
        ...paymentFilter,
      },
      _sum: { amount: true },
    }),
    prisma.lease.findMany({
      where: {
        companyId,
        isDeleted: false,
        tenants: { some: { tenantId } },
        ...buildingFilter,
      },
      include: {
        unit: {
          select: {
            unitNumber: true,
            propertyId: true,
            building: { select: { name: true } },
          },
        },
      },
      orderBy: { startDate: "desc" },
    }),
    prisma.invoice.aggregate({
      where: {
        companyId,
        tenantId,
        isDeleted: false,
        status: { notIn: [InvoiceStatus.CANCELLED, InvoiceStatus.PAID] },
        balance: { gt: 0 },
        ...(managed ? { id: { in: managed.invoiceIds } } : {}),
      },
      _sum: { balance: true },
    }),
  ]);

  const recentPayments = await prisma.financialPayment.findMany({
    where: {
      companyId,
      tenantId,
      isDeleted: false,
      paidAt: { gte: range.from, lte: range.to },
      ...paymentFilter,
    },
    include: { paymentMethod: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  const place = await unitPlaceNamer(prisma, leases.map((l) => l.unit));

  return {
    tenant: {
      id: tenant.id,
      displayName: tenant.displayName ?? "Tenant",
      contactEmail: tenant.contactEmail,
      contactPhone: tenant.contactPhone,
    },
    balance: round2(balanceAgg._sum.balance ?? 0),
    totalInvoiced: round2(invoices._sum.totalAmount ?? 0),
    totalPaid: round2(payments._sum.amount ?? 0),
    leases: leases.map((l) => ({
      id: l.id,
      contractNumber: l.contractNumber,
      unit: l.unit.unitNumber,
      building: place(l.unit),
      startDate: l.startDate.toISOString(),
      endDate: l.endDate?.toISOString() ?? null,
      rentAmount: l.rentAmount,
      status: l.status,
    })),
    recentPayments: recentPayments.map((p) => ({
      id: p.id,
      amount: round2(p.amount),
      paidAt: p.paidAt.toISOString(),
      receiptNumber: p.receiptNumber,
      paymentMethod: p.paymentMethod.name,
      status: p.status,
    })),
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
