/**
 * Pure Owner Ledger rules (no Prisma), shared by owner-ledger.service and
 * the Owner Charge flow for Owner-chargeable Expenses.
 */

/**
 * Money in on an Owner Ledger: rent income, Owner Top-ups, and damage deductions
 * kept from a Security Deposit.
 * Everything else (Service Fees, other fees, Owner Charges, Owner Payouts, Owner
 * Invoice Payments taken from the balance) is money out.
 * `DEPOSIT` is the legacy name of OWNER_TOP_UP, kept for un-migrated rows.
 */
const CREDIT_TYPES = new Set<string>([
  "RENT_INCOME",
  "OWNER_TOP_UP",
  "DAMAGE_DEDUCTION",
  "DEPOSIT",
]);

export function isOwnerLedgerCredit(type: string): boolean {
  return CREDIT_TYPES.has(type);
}

export function ownerLedgerDelta(type: string, amount: number): number {
  return isOwnerLedgerCredit(type) ? amount : -amount;
}

export function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

export type OwnerChargePosting = {
  ownerId: string;
  unitId: string;
  amount: number;
};

export type OwnerChargeExpenseState = {
  isOwnerChargeable: boolean;
  amount: number;
  unitId: string | null;
  /** Owner of the Unit's active Ownership right now, if any. */
  activeOwnerId: string | null;
};

/**
 * Decide how an Expense's Owner Charge must change so the Owner Ledger matches
 * the Expense. `expense: null` means the Expense was deleted.
 *
 * When the Unit is unchanged, an existing charge stays with the Owner it was
 * first posted to (ownership may have moved since); a Unit change charges the
 * new Unit's current Owner.
 */
export function decideOwnerChargeSync(input: {
  existing: OwnerChargePosting | null;
  expense: OwnerChargeExpenseState | null;
}): { reverseExisting: boolean; post: OwnerChargePosting | null } {
  const { existing, expense } = input;

  let desired: OwnerChargePosting | null = null;
  if (expense && expense.isOwnerChargeable && expense.unitId) {
    const amount = roundMoney(Math.abs(expense.amount));
    const ownerId =
      existing && existing.unitId === expense.unitId
        ? existing.ownerId
        : expense.activeOwnerId;
    if (ownerId && amount > 0) {
      desired = { ownerId, unitId: expense.unitId, amount };
    }
  }

  if (!existing) return { reverseExisting: false, post: desired };
  if (
    desired &&
    desired.ownerId === existing.ownerId &&
    desired.unitId === existing.unitId &&
    Math.abs(desired.amount - existing.amount) < 0.005
  ) {
    return { reverseExisting: false, post: null };
  }
  return { reverseExisting: true, post: desired };
}
