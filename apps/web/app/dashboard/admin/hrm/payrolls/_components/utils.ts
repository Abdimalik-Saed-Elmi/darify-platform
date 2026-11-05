import { formatMoney as formatCompanyMoney } from "@/lib/money";
export const MONTHS_FULL = [
  "",
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export const MONTHS_SHORT = [
  "",
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export type LineStatus = "DRAFT" | "PROCESSED" | "PAID";

export function formatPayrollAmount(value: number): string {
  return formatCompanyMoney(value);
}

export function formatPayrollPeriod(month: number, year: number): string {
  return `${MONTHS_FULL[month]} ${year}`;
}

export function formatDateRange(start: string, end: string): string {
  const fmt = (d: string) =>
    new Date(d).toLocaleDateString(undefined, {
      month: "short",
      day: "2-digit",
      year: "numeric",
    });
  return `${fmt(start)} – ${fmt(end)}`;
}

export function formatPayDate(date: string): string {
  return new Date(date).toLocaleDateString(undefined, {
    month: "long",
    day: "2-digit",
    year: "numeric",
  });
}

export function lineStatus(line: {
  status?: string;
  payslip?: { id: string } | null;
}): LineStatus {
  if (line.status === "PAID") return "PAID";
  if (line.status === "PROCESSED" || line.payslip) return "PROCESSED";
  return "DRAFT";
}

export function lineStatusLabel(status: LineStatus): string {
  if (status === "PAID") return "Paid";
  if (status === "PROCESSED") return "Processed";
  return "Draft";
}

export function lineStatusTone(status: LineStatus): string {
  switch (status) {
    case "DRAFT":
      return "bg-slate-100 text-slate-700 ring-1 ring-slate-200";
    case "PROCESSED":
      return "bg-blue-50 text-blue-700 ring-1 ring-blue-200";
    case "PAID":
      return "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200";
  }
}

export function payrollStatusLabel(status: string): string {
  if (status === "PAID") return "Paid";
  if (status === "PROCESSED") return "Processed";
  if (status === "CANCELLED") return "Cancelled";
  return "Draft";
}

export function payrollStatusTone(status: string): string {
  switch (status) {
    case "DRAFT":
      return "bg-slate-100 text-slate-700 ring-1 ring-slate-200";
    case "PROCESSED":
      return "bg-blue-50 text-blue-700 ring-1 ring-blue-200";
    case "PAID":
      return "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200";
    case "CANCELLED":
      return "bg-red-50 text-red-700 ring-1 ring-red-200";
    default:
      return "bg-slate-100 text-slate-700 ring-1 ring-slate-200";
  }
}

export type PayrollBatchTotals = {
  basic: number;
  allowances: number;
  deductions: number;
  net: number;
  staffCount: number;
  draftCount: number;
  processedCount: number;
  paidCount: number;
};

export function computePayrollBatchTotals(
  lines: {
    basicSalary: number;
    totalAllowances: number;
    totalDeductions: number;
    advanceDeduction: number;
    netSalary: number;
    status?: string;
    payslip?: { id: string } | null;
  }[],
): PayrollBatchTotals {
  const totals = lines.reduce(
    (acc, line) => {
      acc.basic += line.basicSalary;
      acc.allowances += line.totalAllowances;
      acc.deductions += line.totalDeductions + line.advanceDeduction;
      acc.net += line.netSalary;
      const status = lineStatus(line);
      if (status === "DRAFT") acc.draftCount += 1;
      else if (status === "PROCESSED") acc.processedCount += 1;
      else acc.paidCount += 1;
      return acc;
    },
    {
      basic: 0,
      allowances: 0,
      deductions: 0,
      net: 0,
      staffCount: lines.length,
      draftCount: 0,
      processedCount: 0,
      paidCount: 0,
    },
  );
  return totals;
}
