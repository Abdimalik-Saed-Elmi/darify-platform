import type { Prisma } from "@prisma/client";
import { notTrue, nullOrUnset } from "@/utils/mongo-filters";
import { FinancialPaymentStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import { companyTimeZone } from "@/areas/platform/company-time-zone";
import { chargeSplitsForPayments } from "@/services/financial/payment-allocation.service";
import type { ChargeAmounts } from "@/services/financial/charges";
import type { DateRange, ReportScope } from "./types";
import {
  billingMonthKeyInRange,
  monthRangeKeys,
  resolveFinancialPaymentBillingMonth,
} from "./billing-month-attribution";

/** Cash collected, split by what it paid for. Only rent is Owner income. */
export type CollectedIncomeSplit = {
  total: number;
  rent: number;
  securityDeposit: number;
  water: number;
  electricity: number;
  waste: number;
};

export function scopedFinancialPaymentWhere(
  scope: ReportScope,
): Prisma.FinancialPaymentWhereInput {
  const base: Prisma.FinancialPaymentWhereInput = {
    companyId: scope.companyId,
    isDeleted: false,
    // Cash reports: a deposit applied to rent at move-out is not new money, nor (brief 15 C) a
    // holding deposit transferred to the lease, whose cash arrived with the reservation.
    AND: [notTrue("fromSecurityDeposit", "FinancialPayment"), notTrue("fromHoldingDeposit", "FinancialPayment")],
  };
  if (scope.unitIds?.length) {
    return { ...base, unitId: { in: scope.unitIds } };
  }
  if (scope.buildingIds?.length) {
    return { ...base, unit: { buildingId: { in: scope.buildingIds } } };
  }
  return base;
}

function financialPaymentsForBillingRange(
  scope: ReportScope,
  range: DateRange,
  timeZone: string,
): Prisma.FinancialPaymentWhereInput {
  const { fromKey, toKey } = monthRangeKeys(range, timeZone);
  return {
    ...scopedFinancialPaymentWhere(scope),
    status: { not: FinancialPaymentStatus.REFUNDED },
    // Billing month only — never cash `paidAt`. Linked payments follow the
    // invoice period; orphan payments use `paymentMonth`.
    OR: [
      {
        invoice: {
          periodStartDate: { gte: range.from, lte: range.to },
        },
      },
      {
        AND: [
          { invoiceId: null },
          { paymentMonth: { gte: fromKey, lte: toKey } },
        ],
      },
    ],
  };
}

function emptySplit(): CollectedIncomeSplit {
  return { total: 0, rent: 0, securityDeposit: 0, water: 0, electricity: 0, waste: 0 };
}

function addCharges(acc: CollectedIncomeSplit, c: ChargeAmounts): CollectedIncomeSplit {
  const rent = round2(acc.rent + c.RENT);
  const securityDeposit = round2(acc.securityDeposit + c.SECURITY_DEPOSIT);
  const water = round2(acc.water + c.WATER);
  const electricity = round2(acc.electricity + c.ELECTRICITY);
  const waste = round2(acc.waste + c.WASTE);
  return {
    rent,
    securityDeposit,
    water,
    electricity,
    waste,
    total: round2(rent + securityDeposit + water + electricity + waste),
  };
}

const invoiceAmountSelect = {
  id: true,
  includesSecurityDeposit: true,
  rentAmount: true,
  securityDepositAmount: true,
  waterAmount: true,
  electricityAmount: true,
  wasteAmount: true,
  totalAmount: true,
  periodStartDate: true,
} as const;

const paymentChargeSelect = {
  id: true,
  amount: true,
  paidAt: true,
  paymentMonth: true,
  allocatedRent: true,
  allocatedDeposit: true,
  allocatedWater: true,
  allocatedElectricity: true,
  allocatedWaste: true,
  invoiceId: true,
  invoice: { select: invoiceAmountSelect },
} as const;

/** Cash collected attributed to the billing month, split by charge. */
export async function aggregateCollectedIncomeSplit(
  scope: ReportScope,
  range: DateRange,
): Promise<CollectedIncomeSplit> {
  const tz = await companyTimeZone(prisma, scope.companyId);
  const financialPayments = await prisma.financialPayment.findMany({
    where: financialPaymentsForBillingRange(scope, range, tz),
    select: paymentChargeSelect,
  });

  const inRange = financialPayments.filter((p) =>
    billingMonthKeyInRange(resolveFinancialPaymentBillingMonth(p, tz), range, tz),
  );
  const splits = await chargeSplitsForPayments(scope.companyId, inRange);

  let split = emptySplit();
  for (const p of inRange) split = addCharges(split, splits.get(p.id)!);
  return split;
}

/** Cash collected attributed to the billing month (not payment date). */
export async function aggregateCollectedIncome(
  scope: ReportScope,
  range: DateRange,
): Promise<number> {
  return (await aggregateCollectedIncomeSplit(scope, range)).total;
}

/** All non-refunded payments received, split by charge. */
export async function aggregateTotalCollectedIncomeSplit(
  scope: ReportScope,
): Promise<CollectedIncomeSplit> {
  const financialPayments = await prisma.financialPayment.findMany({
    where: {
      ...scopedFinancialPaymentWhere(scope),
      status: { not: FinancialPaymentStatus.REFUNDED },
    },
    select: paymentChargeSelect,
    orderBy: [{ paidAt: "asc" }, { id: "asc" }],
  });
  const splits = await chargeSplitsForPayments(scope.companyId, financialPayments);

  let split = emptySplit();
  for (const p of financialPayments) split = addCharges(split, splits.get(p.id)!);
  return split;
}

/** All non-refunded payments received (no date filter). */
export async function aggregateTotalCollectedIncome(
  scope: ReportScope,
): Promise<number> {
  return (await aggregateTotalCollectedIncomeSplit(scope)).total;
}

/** List financial payments whose billing month falls in range. */
export async function listFinancialPaymentsForBillingRange(
  scope: ReportScope,
  range: DateRange,
) {
  const tz = await companyTimeZone(prisma, scope.companyId);
  const { fromKey, toKey } = monthRangeKeys(range, tz);
  const rows = await prisma.financialPayment.findMany({
    where: financialPaymentsForBillingRange(scope, range, tz),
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
  });

  return rows.filter((p) => {
    const key = resolveFinancialPaymentBillingMonth(p, tz);
    return key >= fromKey && key <= toKey;
  });
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
