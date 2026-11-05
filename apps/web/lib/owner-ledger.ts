/** Owner Ledger entry types and their user-facing labels (see CONTEXT.md). */
export type OwnerLedgerType =
  | "RENT_INCOME"
  | "SERVICE_FEE"
  | "OTHER_FEE"
  | "OWNER_TOP_UP"
  | "OWNER_PAYOUT"
  | "OWNER_CHARGE"
  | "DAMAGE_DEDUCTION"
  | "OWNER_INVOICE_PAYMENT";

export const OWNER_LEDGER_TYPE_LABELS: Record<string, string> = {
  RENT_INCOME: "Rent income",
  SERVICE_FEE: "Service fee",
  OTHER_FEE: "Other fee",
  OWNER_TOP_UP: "Owner top-up",
  OWNER_PAYOUT: "Owner payout",
  OWNER_CHARGE: "Owner charge",
  DAMAGE_DEDUCTION: "Damage deduction (security deposit)",
  OWNER_INVOICE_PAYMENT: "Owner invoice payment (from balance)",
  // Legacy names for rows not yet migrated.
  DEPOSIT: "Owner top-up",
  WITHDRAWAL: "Owner payout",
};

const CREDIT_TYPES = new Set(["RENT_INCOME", "OWNER_TOP_UP", "DAMAGE_DEDUCTION", "DEPOSIT"]);

/** Money in on the Owner Ledger (rent income, Owner Top-ups, damage deductions). */
export function isOwnerLedgerCredit(type: string): boolean {
  return CREDIT_TYPES.has(type);
}

export function ownerLedgerTypeLabel(type: string): string {
  return OWNER_LEDGER_TYPE_LABELS[type] ?? type;
}
