import { z } from "zod";
import { leaseTermMonths, type LeaseTerm } from "@/utils/lease-rent";

/**
 * THE DISCOUNT OF A LEASE: its type and its amount are one value. PERCENTAGE holds 0 to 100, FIXED holds 0 or more,
 * and NONE (or no type) holds nothing. PostgreSQL refuses anything else (migrations 0002 and 0007); this is the same
 * rule at the door, for both databases, with a message a person can act on.
 */
export const LEASE_DISCOUNT_TYPES = ["NONE", "FIXED", "PERCENTAGE"] as const;
export type LeaseDiscountType = (typeof LEASE_DISCOUNT_TYPES)[number];

const TYPE_MESSAGE = "Discount type must be NONE, FIXED or PERCENTAGE";

/** Left out: undefined. Null or blank: null, which is no discount. */
export const leaseDiscountTypeField = z.preprocess(
  (v) => (typeof v === "string" ? v.trim() || null : v),
  z.enum(LEASE_DISCOUNT_TYPES, { error: TYPE_MESSAGE }).nullable().optional(),
);
/** A number, or a number as text; a blank text or a yes/no is neither. How much is allowed is leaseDiscountFault's to say. */
export const leaseDiscountAmountField = z.preprocess(
  (v) => (typeof v === "string" && v.trim() ? Number(v) : v),
  z.number("Discount must be a number").nullable().optional(),
);

/** A lease's discount as stored. On MongoDB an old row may hold any text as its type. */
export type LeaseDiscount = { discountType?: string | null; discountAmount?: number | null };
export type LeaseDiscountFault = { field: "discountType" | "discountAmount"; message: string };

/** What is wrong with a discount, or null. */
export function leaseDiscountFault({ discountType, discountAmount }: LeaseDiscount): LeaseDiscountFault | null {
  const type = discountType ?? "NONE";
  const fault = (field: LeaseDiscountFault["field"], message: string) => ({ field, message });
  if (!(LEASE_DISCOUNT_TYPES as readonly string[]).includes(type)) return fault("discountType", TYPE_MESSAGE);
  if (type === "NONE") {
    return discountAmount ? fault("discountAmount", "A discount amount needs a discount type: FIXED or PERCENTAGE") : null;
  }
  if (discountAmount == null) return fault("discountAmount", type === "PERCENTAGE" ? "Enter the discount percentage" : "Enter the discount amount");
  if (discountAmount < 0) return fault("discountAmount", "Discount cannot be negative");
  if (type === "PERCENTAGE" && discountAmount > 100) return fault("discountAmount", "A percentage discount cannot be more than 100");
  return null;
}

/** A fixed discount is spread over the lease's months, so a lease without a number of months cannot have one. */
export function leaseDiscountTermFault({ discountType, discountAmount }: LeaseDiscount, term: LeaseTerm): LeaseDiscountFault | null {
  if (discountType !== "FIXED" || !discountAmount || leaseTermMonths(term)) return null;
  return { field: "discountAmount", message: "A fixed discount is spread over the months of the lease: enter the number of months or an end date" };
}

/**
 * The discount of a lease after an edit that sends some of its fields, or null when it sends neither. A discount
 * switched off has no amount, and another type needs its own amount: 50 of money is not 50 percent. Both columns are written together, so two edits at once cannot leave a mixed pair.
 */
export function leaseDiscountAfterEdit(stored: LeaseDiscount, sent: LeaseDiscount): { discountType: string | null; discountAmount: number | null } | null {
  if (sent.discountType === undefined && sent.discountAmount === undefined) return null;
  const discountType = (sent.discountType === undefined ? stored.discountType : sent.discountType) ?? null;
  const switchedOff = sent.discountType !== undefined && (discountType ?? "NONE") === "NONE";
  const kept = discountType === (stored.discountType ?? null) && !switchedOff ? (stored.discountAmount ?? null) : null;
  // A zero sent with "no discount" is nothing too; any other amount is kept here for leaseDiscountFault to refuse.
  const discountAmount = sent.discountAmount === undefined ? kept : switchedOff ? sent.discountAmount || null : sent.discountAmount;
  return { discountType, discountAmount };
}
