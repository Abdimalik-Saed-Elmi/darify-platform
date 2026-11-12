/**
 * The Ledger Accounts a PM holding deposit moves through (brief 14 D; round 10 R10-D5 (b); brief 15 C,
 * R10-R6 (a)). Both are LIABILITIES: a prospective tenant's holding deposit is never the Company's
 * income (ADR-046's principle, as for a Tenant's Security Deposit and a buyer's reservation deposit),
 * and neither is a forfeited one.
 *
 *   Holding Deposits Held                        (2070)  received and still held for prospective tenants
 *   Forfeited Holding Deposits, owed to owners   (2080)  forfeited, owed to the Unit's owners; pooled, with
 *                                                        a Unit dimension on every line, as the sales
 *                                                        deposit's Owed to Sellers (2060) is
 *
 * Each is created on first use, per Company, with its own unique key, exactly as the sales deposit
 * accounts are (sales-deposit-accounts.ts): 2070 on the first reservation, 2080 on the first forfeit.
 * Neither is in DEFAULT_CHART: that would top up every Company's chart and change the golden master,
 * and a Company that never reserves never sees them. 2070 is deliberately not Security Deposits Held
 * (2000): a holding deposit is not yet a Lease's deposit (R10-D5); on conversion it becomes one through
 * a non-cash Payment on the Lease's deposit Invoice (R10-R4 (a)).
 *
 * 2080 names no owner party: the Owner holding the Unit on the forfeit date is recorded in the
 * ReservationEvent's facts (R10-R6 (a)), and moving it into Owner Funds Payable (2100) per owner is one
 * transfer journal once item A settles who the owner is. It is not in the Owner Ledger until then.
 */
import type { Prisma } from "@prisma/client";
import { createLedgerAccount } from "./books.service";
import { ledgerAccountUniqueKey } from "./chart-of-accounts";
import { JournalRuleError } from "./journal-rules";

type Db = Prisma.TransactionClient;

export const HOLDING_DEPOSIT_ACCOUNTS = {
  HOLDING_DEPOSITS_HELD: { customId: "pm-holding-deposits-held", code: "2070", name: "Holding Deposits Held" },
  // ----- brief 15 C (R10-R6 (a)) -----
  FORFEITED_OWED_TO_OWNERS: { customId: "pm-forfeited-holding-deposits-owed-to-owners", code: "2080", name: "Forfeited Holding Deposits, owed to owners" },
} as const;

export type HoldingDepositLedger = { holdingDepositsHeldId: string };
export type ForfeitedHoldingDepositLedger = { forfeitedOwedToOwnersId: string };

type Spec = (typeof HOLDING_DEPOSIT_ACCOUNTS)[keyof typeof HOLDING_DEPOSIT_ACCOUNTS];

/** One of the Company's holding-deposit liabilities, created if missing (idempotent), asserted a liability. */
async function ensureLiability(db: Db, companyId: string, spec: Spec, what: string): Promise<string> {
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
  // Belt and braces: a holding deposit, held or forfeited, must never land in income.
  if (account.kind !== "LIABILITY") {
    throw new JournalRuleError(`${account.name} must be a liability account to ${what}`);
  }
  return account.id;
}

/** The Company's Holding Deposits Held account, created if missing (idempotent). */
export async function ensureHoldingDepositAccount(db: Db, input: { companyId: string }): Promise<HoldingDepositLedger> {
  return { holdingDepositsHeldId: await ensureLiability(db, input.companyId, HOLDING_DEPOSIT_ACCOUNTS.HOLDING_DEPOSITS_HELD, "hold holding deposits") };
}

/** Brief 15 C (R10-R6 (a)): the Company's Forfeited Holding Deposits, owed to owners account, created on first forfeit. */
export async function ensureForfeitedHoldingDepositAccount(db: Db, input: { companyId: string }): Promise<ForfeitedHoldingDepositLedger> {
  return {
    forfeitedOwedToOwnersId: await ensureLiability(db, input.companyId, HOLDING_DEPOSIT_ACCOUNTS.FORFEITED_OWED_TO_OWNERS, "hold forfeited holding deposits owed to owners"),
  };
}
