import { FinancialPaymentStatus, type Prisma, type UtilityType } from "@prisma/client";
import prisma from "@/lib/prisma";
import { chargeSplitsForPayments } from "@/services/financial/payment-allocation.service";
import {
  combineUsageByType,
  summarizeUtilityUsage,
  type UtilityUsageSummary,
} from "./utility-usage";

const invoiceUtilityField = {
  ELECTRICITY: "electricityAmount",
  WATER: "waterAmount",
  WASTE: "wasteAmount",
} as const;

/**
 * Usage (KW, m³, waste collections), billed and collected for one Utility
 * Provider. `billWhere` scopes external Utility Bills to the period; `range`
 * (null = all time) scopes in-house Utility Charges and Payments.
 */
export async function providerUsage(
  provider: {
    id: string;
    type: UtilityType;
    unitLabel: string;
    isOwnCompanyUtility: boolean;
    parentCompanyId: string;
  },
  billWhere: Prisma.UtilityBillWhereInput,
  range: { from: Date; to: Date } | null,
): Promise<UtilityUsageSummary> {
  if (!provider.isOwnCompanyUtility) {
    const bills = await prisma.utilityBill.findMany({
      where: { utilityCompanyId: provider.id, ...billWhere },
      select: { unitsUsed: true, usageCost: true, status: true },
    });
    return summarizeUtilityUsage({ type: provider.type, unitLabel: provider.unitLabel, bills });
  }

  const charges = await prisma.utilityCharge.findMany({
    where: {
      utilityCompanyId: provider.id,
      isDeleted: false,
      ...(range ? { periodEnd: { gte: range.from, lte: range.to } } : {}),
    },
    select: { unitsUsed: true, amount: true },
  });

  // Money collected: the share of Payments allocated to this utility.
  const field = invoiceUtilityField[provider.type];
  const payments = await prisma.financialPayment.findMany({
    where: {
      companyId: provider.parentCompanyId,
      isDeleted: false,
      status: { not: FinancialPaymentStatus.REFUNDED },
      invoice: { [field]: { gt: 0 } },
      ...(range ? { paidAt: { gte: range.from, lte: range.to } } : {}),
    },
    select: {
      id: true,
      amount: true,
      invoiceId: true,
      allocatedRent: true,
      allocatedDeposit: true,
      allocatedWater: true,
      allocatedElectricity: true,
      allocatedWaste: true,
      invoice: {
        select: {
          id: true,
          includesSecurityDeposit: true,
          rentAmount: true,
          securityDepositAmount: true,
          waterAmount: true,
          electricityAmount: true,
          wasteAmount: true,
          totalAmount: true,
        },
      },
    },
  });
  const splits = await chargeSplitsForPayments(provider.parentCompanyId, payments);
  let collected = 0;
  for (const split of splits.values()) collected += split[provider.type];

  return summarizeUtilityUsage({
    type: provider.type,
    unitLabel: provider.unitLabel,
    charges,
    collectedFromPayments: collected,
  });
}

/** A Company's usage and collections per utility, across all its Utility Providers. */
export async function companyUtilityUsage(
  companyId: string,
  range: { from: Date; to: Date } | null,
): Promise<UtilityUsageSummary[]> {
  const providers = await prisma.utilityCompany.findMany({
    where: { parentCompanyId: companyId, isDeleted: false, isActive: true },
    select: { id: true, type: true, unitLabel: true, isOwnCompanyUtility: true, parentCompanyId: true },
  });
  const billWhere: Prisma.UtilityBillWhereInput = range
    ? { issueDate: { gte: range.from, lte: range.to } }
    : {};
  const rows = await Promise.all(providers.map((p) => providerUsage(p, billWhere, range)));
  return combineUsageByType(rows);
}
