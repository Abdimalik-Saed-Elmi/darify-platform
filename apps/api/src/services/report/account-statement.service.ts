// ----- brief 9 SW -----
import { bookRowVisible } from "@/services/books/book-access";
// ----- end brief 9 SW -----
import prisma from "@/lib/prisma";
import type { DateRange } from "./types";
import {
  CASH_AND_BANK_REFERENCE,
  orderStatementTransactions,
} from "@/services/financial/cash-and-bank-rules";

export type AccountStatementRow = {
  date: string;
  description: string;
  reference: string;
  debit: number;
  credit: number;
  balance: number;
};

export type AccountStatementResult = {
  account: {
    id: string;
    name: string;
    type: string;
    openingBalance: number | null;
    openingDate: string | null;
  };
  openingBalance: number;
  closingBalance: number;
  totalDebits: number;
  totalCredits: number;
  rows: AccountStatementRow[];
};

export async function getAccountStatementReport(
  companyId: string,
  accountId: string,
  range: DateRange,
): Promise<AccountStatementResult | null> {
  const account = await prisma.account.findFirst({
    where: { id: accountId, companyId, isDeleted: false },
    select: {
      id: true,
      name: true,
      type: true,
      balance: true,
      openingBalance: true,
      openingDate: true,
      // ----- brief 9 SW -----
      bookRef: true,
      // ----- end brief 9 SW -----
    },
  });
  if (!account) return null;
  // ----- brief 9 SW ----- a Module's Book's account shows only while the Company may read that Module
  if (!(await bookRowVisible(companyId, account.bookRef, "read"))) return null;
  // ----- end brief 9 SW -----

  const priorTx = await prisma.accountTransaction.findMany({
    where: {
      companyId,
      accountId,
      createdAt: { lt: range.from },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 1,
    select: { balanceAfter: true },
  });

  const openingBalance = priorTx.length > 0 ? round2(priorTx[0].balanceAfter) : 0;

  // A Cash & Bank Account's statement starts from its Opening Balance line.
  const rawTransactions = await prisma.accountTransaction.findMany({
    where: {
      companyId,
      accountId,
      createdAt: { gte: range.from, lte: range.to },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const transactions = orderStatementTransactions(rawTransactions);

  let totalDebits = 0;
  let totalCredits = 0;
  const rows: AccountStatementRow[] = transactions.map((tx) => {
    const debit = tx.type === "DEBIT" ? tx.amount : 0;
    const credit = tx.type === "CREDIT" ? tx.amount : 0;
    totalDebits += debit;
    totalCredits += credit;
    return {
      date: tx.createdAt.toISOString(),
      description:
        tx.referenceType === CASH_AND_BANK_REFERENCE.OPENING_BALANCE
          ? "Opening Balance"
          : (tx.description ?? "Transaction"),
      reference:
        tx.referenceType === CASH_AND_BANK_REFERENCE.OPENING_BALANCE
          ? "—"
          : (tx.referenceId ?? tx.referenceType ?? "—"),
      debit: round2(debit),
      credit: round2(credit),
      balance: round2(tx.balanceAfter),
    };
  });

  const closingBalance =
    rows.length > 0
      ? rows[rows.length - 1].balance
      : openingBalance;

  return {
    account: {
      id: account.id,
      name: account.name,
      type: account.type,
      openingBalance: account.openingBalance,
      openingDate: account.openingDate?.toISOString() ?? null,
    },
    openingBalance,
    closingBalance,
    totalDebits: round2(totalDebits),
    totalCredits: round2(totalCredits),
    rows,
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
