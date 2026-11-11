/**
 * The Ledger Account a PM holding deposit moves through (brief 14 D; round 10 R10-D5 (b)). A
 * LIABILITY: a prospective tenant's holding deposit is never the Company's income (ADR-046's
 * principle, as for a Tenant's Security Deposit and a buyer's reservation deposit).
 *
 *   Holding Deposits Held  (2070)  holding deposits received and still held for prospective tenants
 *
 * It is created on first use, per Company, with its own unique key, exactly as the sales deposit
 * accounts are (sales-deposit-accounts.ts). It is NOT added to DEFAULT_CHART: that would top up every
 * Company's chart and change the golden master, and a Company that never reserves never sees it.
 * It is deliberately not Security Deposits Held (2000): a holding deposit is not yet a Lease's
 * deposit (R10-D5), and what it becomes on conversion is R10-D6's answer.
 */
import type { Prisma } from "@prisma/client";
import { createLedgerAccount } from "./books.service";
import { ledgerAccountUniqueKey } from "./chart-of-accounts";
import { JournalRuleError } from "./journal-rules";

type Db = Prisma.TransactionClient;

export const HOLDING_DEPOSIT_ACCOUNTS = {
  HOLDING_DEPOSITS_HELD: { customId: "pm-holding-deposits-held", code: "2070", name: "Holding Deposits Held" },
} as const;

export type HoldingDepositLedger = { holdingDepositsHeldId: string };

/** The Company's Holding Deposits Held account, created if missing (idempotent). */
export async function ensureHoldingDepositAccount(db: Db, input: { companyId: string }): Promise<HoldingDepositLedger> {
  const spec = HOLDING_DEPOSIT_ACCOUNTS.HOLDING_DEPOSITS_HELD;
  const uniqueKey = ledgerAccountUniqueKey(input.companyId, { customId: spec.customId });
  const account =
    (await db.ledgerAccount.findFirst({ where: { uniqueKey } })) ??
    (await createLedgerAccount(db, input.companyId, {
      uniqueKey,
      kind: "LIABILITY",
      name: spec.name,
      code: spec.code,
      systemKey: null,
      cashAndBankAccountId: null,
      isBuiltIn: true,
    }));
  // Belt and braces: a held deposit must never land in income.
  if (account.kind !== "LIABILITY") {
    throw new JournalRuleError(`${account.name} must be a liability account to hold holding deposits`);
  }
  return { holdingDepositsHeldId: account.id };
}
