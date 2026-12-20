/** The discount of a lease on the screens: what it is worth, and what is wrong with it. The API holds the same rule. */

/** What the discount takes off `subtotal` (monthly rent x months). */
export function leaseDiscountValue(type: string | null | undefined, amount: number | null | undefined, subtotal: number): number {
  if (type === "PERCENTAGE") return subtotal * ((amount ?? 0) / 100);
  if (type === "FIXED") return amount ?? 0;
  return 0;
}

/** The estimated value of the whole contract: rent less discount, and the deposit. */
export function leaseContractValue(lease: {
  rentAmount: number;
  months: number;
  discountType?: string | null;
  discountAmount?: number | null;
  securityDeposit?: number | null;
}): number {
  const subtotal = lease.rentAmount * lease.months;
  const discount = leaseDiscountValue(lease.discountType, lease.discountAmount, subtotal);
  return Math.max(0, subtotal - discount + (lease.securityDeposit ?? 0));
}

/** What is wrong with the amount typed for this type, or null. */
export function leaseDiscountProblem(type: string, typed: string): string | null {
  if (type === "NONE") return null;
  const amount = Number(typed);
  if (!typed.trim() || !Number.isFinite(amount)) return type === "PERCENTAGE" ? "Enter the discount percentage" : "Enter the discount amount";
  if (amount < 0) return "Discount cannot be negative";
  if (type === "PERCENTAGE" && amount > 100) return "A percentage discount cannot be more than 100";
  return null;
}

/** The API's refusal by field ({ discountAmount: ["..."] }) as one message for each; empty when it names no field. */
export function apiFieldErrors(error: unknown): Record<string, string> {
  if (!error || typeof error !== "object" || Array.isArray(error)) return {};
  return Object.fromEntries(
    Object.entries(error).flatMap(([field, messages]) => {
      const first = Array.isArray(messages) ? messages[0] : messages;
      return typeof first === "string" && first ? [[field, first]] : [];
    }),
  );
}
