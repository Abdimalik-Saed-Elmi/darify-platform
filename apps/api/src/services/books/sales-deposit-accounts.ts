/**
 * The two Ledger Accounts a sales reservation deposit moves through (brief 8 G). Both are
 * LIABILITIES: a buyer's deposit is never the Company's income (ADR-046's principle, as for an
 * Owner's rent and a Tenant's Security Deposit).
 *
 *   Buyer Deposits Held  (2050)  deposits received and still held for the buyer
 *   Owed to Sellers      (2060)  a deposit forfeited to, or applied for, the seller, until paid over
 *
 * They are created on first use, per Company, as accounts with their own unique keys. They are NOT
 * added to DEFAULT_CHART: that would top up every Company's chart (PM's included) and change the
 * golden master, and a Company that never sells never sees them. Like the association accounts
 * (brief 8 contracts §3), a sales ledger dimension is a LedgerAccount, not a new JournalLine field.
 */
import type { Prisma } from "@prisma/client";
import { createLedgerAccount } from "./books.service";
import { ledgerAccountUniqueKey } from "./chart-of-accounts";
import { JournalRuleError } from "./journal-rules";

type Db = Prisma.TransactionClient;

export const SALES_DEPOSIT_ACCOUNTS = {
  BUYER_DEPOSITS_HELD: { customId: "sales-buyer-deposits-held", code: "2050", name: "Buyer Deposits Held" },
  OWED_TO_SELLERS: { customId: "sales-owed-to-sellers", code: "2060", name: "Owed to Sellers" },
} as const;

export type SalesDepositLedger = { buyerDepositsHeldId: string; owedToSellersId: string };

async function ensureLiability(
  db: Db,
  companyId: string,
  spec: (typeof SALES_DEPOSIT_ACCOUNTS)[keyof typeof SALES_DEPOSIT_ACCOUNTS],
): Promise<string> {
  const uniqueKey = ledgerAccountUniqueKey(companyId, { customId: spec.customId });
  const account =
    (await db.ledgerAccount.findFirst({ where: { uniqueKey } })) ??
    (await createLedgerAccount(db, companyId, {
      uniqueKey,
      kind: "LIABILITY",
      name: spec.name,
      code: spec.code,
      systemKey: null,
      cashAndBankAccountId: null,
      isBuiltIn: true,
    }));
  // Belt and braces: the held deposit and what is owed to a seller must never land in income.
  if (account.kind !== "LIABILITY") {
    throw new JournalRuleError(`${account.name} must be a liability account to hold sales deposits`);
  }
  return account.id;
}

/** The Company's sales deposit accounts, created if missing (idempotent). */
export async function ensureSalesDepositAccounts(db: Db, input: { companyId: string }): Promise<SalesDepositLedger> {
  const buyerDepositsHeldId = await ensureLiability(db, input.companyId, SALES_DEPOSIT_ACCOUNTS.BUYER_DEPOSITS_HELD);
  const owedToSellersId = await ensureLiability(db, input.companyId, SALES_DEPOSIT_ACCOUNTS.OWED_TO_SELLERS);
  return { buyerDepositsHeldId, owedToSellersId };
}
