import prisma from "@/lib/prisma";
import { SalaryAdvanceStatus } from "@prisma/client";

export type PayrollLineComputation = {
  employeeId: string;
  salaryStructureId: string;
  basicSalary: number;
  grossSalary: number;
  totalAllowances: number;
  totalDeductions: number;
  advanceDeduction: number;
  netSalary: number;
  allowanceBreakdown: { id: string; name: string; amount: number }[];
  deductionBreakdown: { id: string; name: string; amount: number }[];
};

export async function findActiveSalaryStructure(
  companyId: string,
  employeeId: string,
  periodStart: Date,
  periodEnd: Date,
) {
  return prisma.salaryStructure.findFirst({
    where: {
      companyId,
      employeeId,
      isDeleted: false,
      isActive: true,
      effectiveFrom: { lte: periodEnd },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: periodStart } }],
    },
    include: {
      allowances: { include: { allowance: true } },
      deductions: { include: { deduction: true } },
    },
    orderBy: { effectiveFrom: "desc" },
  });
}

export function recomputeLineFromParts(input: {
  basicSalary: number;
  allowanceBreakdown: { id: string; name: string; amount: number }[];
  deductionBreakdown: { id: string; name: string; amount: number }[];
  advanceDeduction: number;
}): Omit<PayrollLineComputation, "employeeId" | "salaryStructureId"> {
  const totalAllowances = input.allowanceBreakdown.reduce((s, a) => s + a.amount, 0);
  const totalDeductions = input.deductionBreakdown.reduce((s, d) => s + d.amount, 0);
  const grossSalary = input.basicSalary + totalAllowances;
  const netSalary = Math.max(
    0,
    grossSalary - totalDeductions - input.advanceDeduction,
  );

  return {
    basicSalary: input.basicSalary,
    grossSalary,
    totalAllowances,
    totalDeductions,
    advanceDeduction: input.advanceDeduction,
    netSalary,
    allowanceBreakdown: input.allowanceBreakdown,
    deductionBreakdown: input.deductionBreakdown,
  };
}

export function computePayrollLine(
  structure: NonNullable<Awaited<ReturnType<typeof findActiveSalaryStructure>>>,
  advanceDeduction: number,
): PayrollLineComputation {
  const allowanceBreakdown = structure.allowances
    // Only the structure's own Company's: a link to another Company's allowance or deduction is never paid.
    .filter((a) => a.allowance.isActive && !a.allowance.isDeleted && a.allowance.companyId === structure.companyId)
    .map((a) => ({
      id: a.allowance.id,
      name: a.allowance.name,
      amount: a.allowance.amount,
    }));

  const deductionBreakdown = structure.deductions
    .filter((d) => d.deduction.isActive && !d.deduction.isDeleted && d.deduction.companyId === structure.companyId)
    .map((d) => ({
      id: d.deduction.id,
      name: d.deduction.name,
      amount: d.deduction.amount,
    }));

  const totalAllowances = allowanceBreakdown.reduce((s, a) => s + a.amount, 0);
  const totalDeductions = deductionBreakdown.reduce((s, d) => s + d.amount, 0);
  const basicSalary = structure.basicSalary;
  const grossSalary = basicSalary + totalAllowances;
  const netSalary = Math.max(
    0,
    grossSalary - totalDeductions - advanceDeduction,
  );

  return {
    employeeId: structure.employeeId,
    salaryStructureId: structure.id,
    basicSalary,
    grossSalary,
    totalAllowances,
    totalDeductions,
    advanceDeduction,
    netSalary,
    allowanceBreakdown,
    deductionBreakdown,
  };
}

export async function getLumpSumAdvanceDeduction(
  companyId: string,
  employeeId: string,
): Promise<{ amount: number; advanceIds: string[] }> {
  const advances = await prisma.salaryAdvance.findMany({
    where: {
      companyId,
      employeeId,
      isDeleted: false,
      repaymentType: "LUMP_SUM",
      status: { in: [SalaryAdvanceStatus.APPROVED, SalaryAdvanceStatus.PAID] },
      remainingBalance: { gt: 0 },
    },
  });

  const amount = advances.reduce((s, a) => s + a.remainingBalance, 0);
  return { amount, advanceIds: advances.map((a) => a.id) };
}
