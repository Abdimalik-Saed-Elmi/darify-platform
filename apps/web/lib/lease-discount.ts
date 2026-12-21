/** The discount of a lease on the screens: what it is worth, and what is wrong with it. The API holds the same rule. */

/** Money to whole cents, half up, as the API rounds it (apps/api/src/utils/lease-rent.ts). */
const toCents = (n: number) => Math.round(Number((n * 100).toPrecision(14)));

type DiscountedRent = {
  rentAmount: number;
  /** The months of the whole lease. */
  months: number;
  /** The months of one billing period (1 when not given): a percentage is rounded on each period's rent. */
  periodMonths?: number | null;
  discountType?: string | null;
  discountAmount?: number | null;
};

/** The rent of the whole lease after its discount: what its rent invoices add up to. */
export function leaseTermRent({ rentAmount, months, periodMonths, discountType, discountAmount }: DiscountedRent): number {
  const subtotal = rentAmount * months;
  const amount = discountAmount ?? 0;
  if (discountType === "PERCENTAGE") {
    const every = periodMonths && periodMonths > 0 && months % periodMonths === 0 ? periodMonths : 1;
    return (Math.max(0, toCents((rentAmount * every * (100 - amount)) / 100)) * (months / every)) / 100;
  }
  if (discountType === "FIXED") return Math.max(0, toCents(subtotal) - toCents(amount)) / 100;
  return subtotal;
}

/** The rent of a period of `periodMonths` after the discount, as invoiced. The last invoice of the lease takes the rounding. */
export function rentAfterDiscount({ rentAmount, months, discountType, discountAmount }: DiscountedRent, periodMonths: number): number {
  const full = toCents(rentAmount * periodMonths);
  const amount = discountAmount ?? 0;
  if (discountType === "PERCENTAGE") return Math.max(0, toCents((rentAmount * periodMonths * (100 - amount)) / 100)) / 100;
  if (discountType === "FIXED" && months > 0) return Math.max(0, full - Math.floor(toCents(amount) / months) * Math.min(periodMonths, months)) / 100;
  return full / 100;
}

/** The estimated value of the whole contract: rent less discount, and the deposit, which is never discounted. */
export function leaseContractValue(lease: DiscountedRent & { securityDeposit?: number | null }): number {
  return leaseTermRent(lease) + (lease.securityDeposit ?? 0);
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
