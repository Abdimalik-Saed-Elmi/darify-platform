/**
 * Security Deposit settlement at move-out. The Company holds the deposit and
 * owes it back; it is never Owner income. Deductions for unpaid rent count as
 * rent (and flow to the Owner), damage deductions go to the Owner, cleaning and
 * other deductions stay with the Company, and the rest is refunded to the Tenant.
 */
export type DepositSettlement = {
  unpaidRentToOwner: number;
  damagesToOwner: number;
  retainedByCompany: number;
  refundToTenant: number;
};

function amount(n: number | null | undefined): number {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

/** The words a typed deduction gets when it is not in cents. */
const DEDUCTION_LABEL = { unpaidRent: "unpaid rent", damages: "damages", cleaning: "cleaning", other: "other" } as const;

/**
 * Each deduction typed at move-out is money in cents: one with more than two decimals is refused, never rounded
 * (the route's schema refuses it 400 first; this is the rule's own check, for a caller that passes no route).
 */
function refuseDeductionsNotInCents(input: Partial<Record<keyof typeof DEDUCTION_LABEL, number | null>>): void {
  for (const key of Object.keys(DEDUCTION_LABEL) as (keyof typeof DEDUCTION_LABEL)[]) {
    const n = input[key];
    if (typeof n === "number" && Number.isFinite(n) && Math.round(n * 100) / 100 !== n) {
      throw new Error(`The ${DEDUCTION_LABEL[key]} deduction (${n}) must be an amount with at most two decimals`);
    }
  }
}

export function settleSecurityDeposit(input: {
  held: number;
  unpaidRent?: number | null;
  damages?: number | null;
  cleaning?: number | null;
  other?: number | null;
}): DepositSettlement {
  refuseDeductionsNotInCents(input);
  const held = amount(input.held);
  const unpaidRentToOwner = amount(input.unpaidRent);
  const damagesToOwner = amount(input.damages);
  const retainedByCompany = Math.round((amount(input.cleaning) + amount(input.other)) * 100) / 100;
  const deducted = Math.round((unpaidRentToOwner + damagesToOwner + retainedByCompany) * 100) / 100;
  if (deducted > held + 0.005) {
    throw new Error(
      `Deductions (${deducted.toFixed(2)}) exceed the security deposit held (${held.toFixed(2)})`,
    );
  }
  return {
    unpaidRentToOwner,
    damagesToOwner,
    retainedByCompany,
    refundToTenant: Math.round((held - deducted) * 100) / 100,
  };
}

/**
 * Spread the unpaid-rent deduction over the lease's open Invoices, oldest
 * first (callers pass them in that order).
 */
export function applyDepositToUnpaidRent(
  deduction: number,
  invoices: Array<{ invoiceId: string; rentOwed: number }>,
): Array<{ invoiceId: string; amount: number }> {
  let left = amount(deduction);
  const owed = Math.round(invoices.reduce((s, i) => s + amount(i.rentOwed), 0) * 100) / 100;
  if (left > owed + 0.005) {
    throw new Error(
      `Unpaid rent deduction (${left.toFixed(2)}) is more than the rent still owed (${owed.toFixed(2)})`,
    );
  }
  const out: Array<{ invoiceId: string; amount: number }> = [];
  for (const inv of invoices) {
    if (left <= 0) break;
    const take = Math.round(Math.min(left, amount(inv.rentOwed)) * 100) / 100;
    if (take <= 0) continue;
    out.push({ invoiceId: inv.invoiceId, amount: take });
    left = Math.round((left - take) * 100) / 100;
  }
  return out;
}
