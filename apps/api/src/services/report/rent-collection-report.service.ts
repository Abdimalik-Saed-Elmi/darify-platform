import { InvoiceStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import { companyTimeZone } from "@/areas/platform/company-time-zone";
import { unitPlaceName } from "@/utils/unit-place";
import {
  allocatePaymentsChronologically,
  emptyCharges,
  invoiceChargeAmounts,
  sumCharges,
  type ChargeAmounts,
} from "@/services/financial/charges";
import type { DateRange, ReportScope } from "./types";
import {
  calendarMonthKey,
  monthRangeKeys,
  resolveFinancialPaymentBillingMonth,
} from "./billing-month-attribution";
import { scopedFinancialPaymentWhere } from "./collected-income.service";
import { toCents } from "@/services/books/journal-rules";

export type RentCollectionRow = {
  id: string;
  source: "invoice" | "payment";
  invoiceNumber: string | null;
  tenant: string;
  apartment: string;
  buildingName: string;
  unitNumber: string;
  month: string;
  /** Billed rent portion on the invoice (or full amount for orphan payments). */
  rentAmount: number;
  /** Billed security deposit portion on the invoice. */
  securityDepositAmount: number;
  /** Collected rent attributed to this row (payment allocations). */
  collectedRent: number;
  /** Collected security deposit attributed to this row. */
  collectedSecurityDeposit: number;
  /** Billed and collected amount per charge (rent, deposit, utilities). */
  charges: ChargeAmounts;
  collected: ChargeAmounts;
  totalAmount: number;
  paidAmount: number;
  unpaidAmount: number;
  paymentMethod: string;
  status: string;
  date: string;
  invoiceDate: string;
};

export type RentCollectionReportResult = {
  kpis: {
    /** Collected rent for the period (matches payment register / Excel). */
    totalRent: number;
    /** Collected security deposit for the period. */
    totalSecurityDeposit: number;
    /** Collected per charge for the period (utilities included). */
    collectedByCharge: ChargeAmounts;
    totalPaid: number;
    totalUnpaid: number;
    totalOverdue: number;
    counts: {
      total: number;
      unpaid: number;
      partiallyPaid: number;
      paid: number;
      overdue: number;
    };
  };
  rows: RentCollectionRow[];
};

export type RentCollectionReportOptions = {
  allTime?: boolean;
  status?:
    | "PENDING"
    | "PARTIALLY_PAID"
    | "PAID"
    | "OVERDUE"
    | "UNPAID"
    | "PAID_OR_PARTIAL";
};

export async function getRentCollectionReport(
  scope: ReportScope,
  range: DateRange,
  options: RentCollectionReportOptions = {},
): Promise<RentCollectionReportResult> {
  const buildingFilter = scope.buildingIds?.length
    ? { buildingId: { in: scope.buildingIds } }
    : {};

  const asOf = range.to;
  const periodFilter = options.allTime
    ? {}
    : { periodStartDate: { gte: range.from, lte: range.to } };

  const tz = await companyTimeZone(prisma, scope.companyId);
  const { fromKey, toKey } = monthRangeKeys(range, tz);
  // Orphans: billing month only (`paymentMonth`) — never cash `paidAt`.
  const orphanPaymentWhere = {
    ...scopedFinancialPaymentWhere(scope),
    invoiceId: null,
    ...(options.allTime
      ? {}
      : { paymentMonth: { gte: fromKey, lte: toKey } }),
  };

  const [invoices, orphanPaymentCandidates] = await Promise.all([
    prisma.invoice.findMany({
      where: {
        companyId: scope.companyId,
        isDeleted: false,
        status: { not: InvoiceStatus.CANCELLED },
        ...buildingFilter,
        ...periodFilter,
      },
      include: {
        tenant: { select: { displayName: true } },
        unit: {
          select: {
            unitNumber: true,
            building: { select: { name: true } },
          },
        },
        building: { select: { name: true } },
        payments: {
          where: { isDeleted: false, status: { not: "REFUNDED" } },
          orderBy: [{ paidAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            amount: true,
            allocatedRent: true,
            allocatedDeposit: true,
            allocatedWater: true,
            allocatedElectricity: true,
            allocatedWaste: true,
            paidAt: true,
            paymentMethod: { select: { name: true } },
          },
        },
      },
      orderBy: { periodStartDate: "desc" },
    }),
    prisma.financialPayment.findMany({
      where: orphanPaymentWhere,
      include: {
        tenant: { select: { displayName: true } },
        unit: {
          select: {
            unitNumber: true,
            building: { select: { name: true } },
          },
        },
        paymentMethod: { select: { name: true } },
        invoice: { select: { periodStartDate: true } },
      },
      orderBy: { paidAt: "desc" },
    }),
  ]);

  const orphanPayments = options.allTime
    ? orphanPaymentCandidates
    : orphanPaymentCandidates.filter((p) => {
        const key = resolveFinancialPaymentBillingMonth(p, tz);
        return key >= fromKey && key <= toKey;
      });

  const allRows: RentCollectionRow[] = [];

  for (const inv of invoices) {
    const charges = invoiceChargeAmounts(inv);
    const rentAmount = charges.RENT;
    const securityDepositAmount = charges.SECURITY_DEPOSIT;
    const paidAmount = round2(inv.paidAmount);
    const unpaidAmount = round2(inv.balance);

    let collected = emptyCharges();
    for (const split of allocatePaymentsChronologically(charges, inv.payments).values()) {
      collected = sumCharges(collected, split);
    }
    const collectedRent = collected.RENT;
    const collectedSecurityDeposit = collected.SECURITY_DEPOSIT;

    // Keep PARTIALLY_PAID as primary status; overdue is a UI badge via dueDate.
    const status = collectionRowStatus(inv.status, paidAmount, unpaidAmount);

    const buildingName =
      inv.building?.name ?? inv.unit.building?.name ?? "—";
    const latestMethod =
      inv.payments[inv.payments.length - 1]?.paymentMethod.name ?? "—";

    allRows.push({
      id: inv.id,
      source: "invoice",
      invoiceNumber: inv.invoiceNumber,
      tenant: inv.tenant.displayName ?? "Tenant",
      apartment: `${buildingName} / ${inv.unit.unitNumber}`,
      buildingName,
      unitNumber: inv.unit.unitNumber,
      month: calendarMonthKey(inv.periodStartDate, tz),
      rentAmount,
      securityDepositAmount,
      collectedRent,
      collectedSecurityDeposit,
      charges,
      collected,
      totalAmount: round2(inv.totalAmount),
      paidAmount,
      unpaidAmount,
      paymentMethod: latestMethod,
      status,
      date: inv.dueDate.toISOString(),
      invoiceDate: inv.invoiceDate.toISOString(),
    });
  }

  for (const p of orphanPayments) {
    const amount = round2(p.amount);
    const buildingName = unitPlaceName(p.unit);
    const unitNumber = p.unit?.unitNumber ?? "—";

    allRows.push({
      id: p.id,
      source: "payment",
      invoiceNumber: p.receiptNumber,
      tenant: p.tenant.displayName ?? "Tenant",
      apartment: p.unit ? `${buildingName} / ${unitNumber}` : "—",
      buildingName,
      unitNumber,
      month: resolveFinancialPaymentBillingMonth(p, tz),
      rentAmount: amount,
      securityDepositAmount: 0,
      collectedRent: amount,
      collectedSecurityDeposit: 0,
      charges: { ...emptyCharges(), RENT: amount },
      collected: { ...emptyCharges(), RENT: amount },
      totalAmount: amount,
      paidAmount: amount,
      unpaidAmount: 0,
      paymentMethod: p.paymentMethod.name,
      status: "PAID",
      date: p.paidAt.toISOString(),
      invoiceDate: p.paidAt.toISOString(),
    });
  }

  allRows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  // Status filter applies to the table + count cards only.
  // Money KPIs stay period-wide so hero totals match the collection register
  // (e.g. Book1) even when the user filters the grid to Paid.
  const rows = options.status
    ? filterRowsByStatus(allRows, options.status)
    : allRows;

  const counts = {
    total: rows.length,
    unpaid: 0,
    partiallyPaid: 0,
    paid: 0,
    /** Subset of unpaid — indicator only. */
    overdue: 0,
  };

  for (const row of rows) {
    if (row.status === "PENDING" || row.status === "OVERDUE") {
      counts.unpaid += 1;
      if (row.status === "OVERDUE" || isDuePast(row.date, asOf)) {
        counts.overdue += 1;
      }
    } else if (row.status === "PARTIALLY_PAID") {
      counts.partiallyPaid += 1;
      if (isDuePast(row.date, asOf)) counts.overdue += 1;
    } else if (row.status === "PAID") counts.paid += 1;
  }

  let totalRent = 0;
  let totalSecurityDeposit = 0;
  let collectedByCharge = emptyCharges();
  let totalPaid = 0;
  let totalUnpaid = 0;
  let totalOverdue = 0;

  for (const row of allRows) {
    totalRent += row.collectedRent;
    totalSecurityDeposit += row.collectedSecurityDeposit;
    collectedByCharge = sumCharges(collectedByCharge, row.collected);
    totalPaid += row.paidAmount;
    totalUnpaid += row.unpaidAmount;
    if (
      row.unpaidAmount > 0 &&
      (row.status === "OVERDUE" || isDuePast(row.date, asOf))
    ) {
      totalOverdue += row.unpaidAmount;
    }
  }

  return {
    kpis: {
      totalRent: round2(totalRent),
      totalSecurityDeposit: round2(totalSecurityDeposit),
      collectedByCharge,
      totalPaid: round2(totalPaid),
      totalUnpaid: round2(totalUnpaid),
      totalOverdue: round2(totalOverdue),
      counts,
    },
    rows,
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/** Primary collection status — never collapse partials into OVERDUE. */
function collectionRowStatus(
  dbStatus: string,
  paidAmount: number,
  unpaidAmount: number,
): string {
  if (dbStatus === InvoiceStatus.CANCELLED) return "CANCELLED";
  if (toCents(unpaidAmount) <= 0 || dbStatus === InvoiceStatus.PAID) return "PAID";
  if (paidAmount > 0 || dbStatus === InvoiceStatus.PARTIALLY_PAID) {
    return "PARTIALLY_PAID";
  }
  if (dbStatus === InvoiceStatus.OVERDUE) return "OVERDUE";
  return "PENDING";
}

function filterRowsByStatus(
  rows: RentCollectionRow[],
  status: NonNullable<RentCollectionReportOptions["status"]>,
): RentCollectionRow[] {
  if (status === "UNPAID") {
    return rows.filter(
      (r) => r.status === "PENDING" || r.status === "OVERDUE",
    );
  }
  if (status === "PAID" || status === "PAID_OR_PARTIAL") {
    // Collection view: fully paid + partial collections (Book1-style register).
    return rows.filter(
      (r) => r.status === "PAID" || r.status === "PARTIALLY_PAID",
    );
  }
  return rows.filter((r) => r.status === status);
}

function isDuePast(dueIso: string, asOf: Date): boolean {
  const due = new Date(dueIso);
  if (Number.isNaN(due.getTime())) return false;
  return due < asOf;
}
