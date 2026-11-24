import prisma from "@/lib/prisma";
import { InvoiceStatus } from "@prisma/client";
import type { DateRange } from "./types";
import { assembleStatement, sortStatementEntries } from "@/utils/statement-lines";

export type TenantStatementRow = {
  date: string;
  description: string;
  reference: string;
  debit: number;
  credit: number;
  balance: number;
};

export type TenantStatementResult = {
  tenant: { id: string; displayName: string };
  openingBalance: number;
  closingBalance: number;
  totalDebit: number;
  totalCredit: number;
  rows: TenantStatementRow[];
};

export async function getTenantStatementReport(
  companyId: string,
  tenantId: string,
  range: DateRange,
): Promise<TenantStatementResult | null> {
  const tenant = await prisma.tenant.findFirst({
    where: { id: tenantId, companyId, isDeleted: false },
    select: { id: true, displayName: true },
  });
  if (!tenant) return null;

  const [priorInvoices, priorPayments, periodInvoices, periodPayments] =
    await Promise.all([
      prisma.invoice.findMany({
        where: {
          companyId,
          tenantId,
          isDeleted: false,
          status: { not: InvoiceStatus.CANCELLED },
          invoiceDate: { lt: range.from },
        },
        select: { totalAmount: true },
      }),
      prisma.financialPayment.findMany({
        where: {
          companyId,
          tenantId,
          isDeleted: false,
          paidAt: { lt: range.from },
        },
        select: { amount: true },
      }),
      prisma.invoice.findMany({
        where: {
          companyId,
          tenantId,
          isDeleted: false,
          status: { not: InvoiceStatus.CANCELLED },
          invoiceDate: { gte: range.from, lte: range.to },
        },
        select: {
          id: true,
          invoiceNumber: true,
          totalAmount: true,
          invoiceDate: true,
          notes: true,
        },
        orderBy: { invoiceDate: "asc" },
      }),
      prisma.financialPayment.findMany({
        where: {
          companyId,
          tenantId,
          isDeleted: false,
          paidAt: { gte: range.from, lte: range.to },
        },
        select: {
          id: true,
          receiptNumber: true,
          amount: true,
          paidAt: true,
          notes: true,
        },
        orderBy: { paidAt: "asc" },
      }),
    ]);

  let openingBalance = 0;
  for (const inv of priorInvoices) {
    openingBalance += inv.totalAmount;
  }
  for (const p of priorPayments) {
    openingBalance -= p.amount;
  }
  openingBalance = round2(openingBalance);

  type Entry = {
    date: Date;
    description: string;
    reference: string;
    debit: number;
    credit: number;
  };

  const entries: Entry[] = [];

  for (const inv of periodInvoices) {
    entries.push({
      date: inv.invoiceDate,
      description: inv.notes ?? "Rent invoice",
      reference: inv.invoiceNumber,
      debit: inv.totalAmount,
      credit: 0,
    });
  }
  for (const p of periodPayments) {
    entries.push({
      date: p.paidAt,
      description: p.notes ?? "Payment received",
      reference: p.receiptNumber,
      debit: 0,
      credit: p.amount,
    });
  }

  sortStatementEntries(entries);

  const statement = assembleStatement(openingBalance, entries, { round: round2 });
  const rows: TenantStatementRow[] = statement.lines.map((l) => ({
    date: l.date.toISOString(),
    description: l.description,
    reference: l.reference,
    debit: round2(l.debit),
    credit: round2(l.credit),
    balance: l.balance,
  }));

  return {
    tenant: { id: tenant.id, displayName: tenant.displayName ?? "Tenant" },
    openingBalance,
    closingBalance: statement.closingBalance,
    totalDebit: statement.totalDebit,
    totalCredit: statement.totalCredit,
    rows,
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
