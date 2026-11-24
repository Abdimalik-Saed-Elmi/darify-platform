import prisma from "@/lib/prisma";

export function computeBillAmounts(input: {
  previousReading: number;
  currentReading: number;
  ratePerUnit: number;
  previousBalance?: number;
}) {
  const unitsUsed = Math.max(0, input.currentReading - input.previousReading);
  const usageCost = Math.round(unitsUsed * input.ratePerUnit * 100) / 100;
  const previousBalance = input.previousBalance ?? 0;
  const totalAmount = Math.round((usageCost + previousBalance) * 100) / 100;

  return { unitsUsed, usageCost, previousBalance, totalAmount };
}

/** Fixed-fee (waste) bill: no meter readings or consumption. */
export function computeFixedBillAmounts(input: {
  fixedAmount: number;
  previousBalance?: number;
}) {
  const usageCost = Math.round(input.fixedAmount * 100) / 100;
  const previousBalance = input.previousBalance ?? 0;
  const totalAmount = Math.round((usageCost + previousBalance) * 100) / 100;

  return {
    previousReading: 0,
    currentReading: 0,
    unitsUsed: 0,
    ratePerUnit: 0,
    usageCost,
    previousBalance,
    totalAmount,
  };
}

export async function getCustomerPreviousReading(
  utilityCustomerId: string,
): Promise<number> {
  const lastBill = await prisma.utilityBill.findFirst({
    where: {
      utilityCustomerId,
      status: { not: "CANCELLED" },
    },
    orderBy: { issueDate: "desc" },
    select: { currentReading: true },
  });
  return lastBill?.currentReading ?? 0;
}

export async function getCustomerPreviousBalance(
  utilityCustomerId: string,
): Promise<number> {
  // Own usage of each unpaid bill: totals already carry earlier balances.
  const unpaid = await prisma.utilityBill.aggregate({
    where: {
      utilityCustomerId,
      status: { in: ["DRAFT", "SENT"] },
    },
    _sum: { usageCost: true },
  });
  return Math.round((unpaid._sum.usageCost ?? 0) * 100) / 100;
}
