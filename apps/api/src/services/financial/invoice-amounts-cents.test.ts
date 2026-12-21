import { describe, expect, it, vi } from "vitest";

/**
 * An Invoice's amounts are cents. 500 + 291.67 is 791.6700000000001 in floating point; the total an Invoice stores
 * is the sum rounded to cents, and a payment that covers the total to the cent makes the Invoice PAID even when a
 * total stored earlier still carries the float's tail. Synthetic figures only.
 */
vi.mock("@/lib/prisma", () => ({ default: {} }));

import { computeInvoiceStatus } from "./account-ledger.service";
import { resolveInvoiceAmounts } from "./security-deposit-invoice.service";

const due = new Date(Date.UTC(2099, 0, 1));

describe("computeInvoiceStatus compares in cents", () => {
  it("a payment equal to the total in cents is PAID, whatever float tail the total carries", () => {
    expect(computeInvoiceStatus(500 + 291.67, 791.67, due)).toBe("PAID");
    expect(computeInvoiceStatus(756.33, 500 + 256.33, due)).toBe("PAID");
  });
  it("a payment a cent short is PARTIALLY_PAID", () => {
    expect(computeInvoiceStatus(791.67, 791.66, due)).toBe("PARTIALLY_PAID");
  });
  it("cancelled, unpaid and overpaid read as before", () => {
    expect(computeInvoiceStatus(791.67, 791.67, due, true)).toBe("CANCELLED");
    expect(computeInvoiceStatus(791.67, 0, due)).toBe("PENDING");
    expect(computeInvoiceStatus(791.67, 800, due)).toBe("PAID");
  });
});

describe("resolveInvoiceAmounts returns cents", () => {
  it("rent plus deposit is summed to the cent", () => {
    expect(resolveInvoiceAmounts({ includeRent: true, includeSecurityDeposit: true, rentAmountInput: 291.67, leaseSecurityDeposit: 500 })).toEqual({
      rentAmount: 291.67,
      securityDepositAmount: 500,
      totalAmount: 791.67,
      includesSecurityDeposit: true,
    });
  });
  it("a line typed past the cent is stored to the cent", () => {
    expect(resolveInvoiceAmounts({ includeRent: true, includeSecurityDeposit: true, rentAmountInput: 291.666, leaseSecurityDeposit: 500.004 })).toEqual({
      rentAmount: 291.67,
      securityDepositAmount: 500,
      totalAmount: 791.67,
      includesSecurityDeposit: true,
    });
  });
});
