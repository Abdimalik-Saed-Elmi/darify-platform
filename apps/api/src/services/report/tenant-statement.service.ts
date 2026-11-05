import prisma from "@/lib/prisma";
import { InvoiceStatus } from "@prisma/client";
import type { DateRange } from "./types";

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

  entries.sort((a, b) => a.date.getTime() - b.date.getTime());

  let running = openingBalance;
  let totalDebit = 0;
  let totalCredit = 0;
  const rows: TenantStatementRow[] = [];

  for (const e of entries) {
    totalDebit += e.debit;
    totalCredit += e.credit;
    running = round2(running + e.debit - e.credit);
    rows.push({
      date: e.date.toISOString(),
      description: e.description,
      reference: e.reference,
      debit: round2(e.debit),
      credit: round2(e.credit),
      balance: running,
    });
  }

  return {
    tenant: { id: tenant.id, displayName: tenant.displayName ?? "Tenant" },
    openingBalance,
    closingBalance: running,
    totalDebit: round2(totalDebit),
    totalCredit: round2(totalCredit),
    rows,
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
