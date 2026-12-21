/**
 * A BALANCE IS COMPARED IN CENTS (pure rules). A balance stored earlier with a floating-point tail (1e-13) is nothing
 * owed; a cent is still owed. The same rules on real databases: src/test-support/payment-cents-cases.ts.
 */
import { describe, expect, it } from "vitest";
import { isInvoiceOpen, shouldMarkOverdue } from "@/services/reminders/invoice-reminder-rules";
import { computeOwnerInvoiceStatus, isOwnerInvoicePastDue } from "@/services/owner-invoice/owner-invoice-rules";
import { settleSecurityDeposit } from "./deposit-settlement";

const due = new Date(Date.UTC(2025, 2, 5));
const later = new Date(Date.UTC(2025, 5, 1));
const TAIL = 1e-13;

describe("reminder rules compare the balance in cents", () => {
  it("a balance of 1e-13 is not open and is never marked overdue", () => {
    expect(isInvoiceOpen({ status: "PENDING", balance: TAIL })).toBe(false);
    expect(shouldMarkOverdue({ status: "PENDING", balance: TAIL, dueDate: due }, "2025-06-01")).toBe(false);
  });
  it("a balance of one cent is open and is marked overdue", () => {
    expect(isInvoiceOpen({ status: "PENDING", balance: 0.01 })).toBe(true);
    expect(shouldMarkOverdue({ status: "PENDING", balance: 0.01, dueDate: due }, "2025-06-01")).toBe(true);
  });
});

describe("Owner Invoice rules compare in cents", () => {
  it("a balance of 1e-13 is not past due; a cent is", () => {
    expect(isOwnerInvoicePastDue({ status: "PARTIALLY_PAID", balance: TAIL, dueDate: due }, later)).toBe(false);
    expect(isOwnerInvoicePastDue({ status: "PARTIALLY_PAID", balance: 0.01, dueDate: due }, later)).toBe(true);
  });
  it("paid to the cent is PAID; a cent short is not", () => {
    expect(computeOwnerInvoiceStatus({ totalAmount: 791.67, paidAmount: 500 + 291.67, dueDate: due, now: later })).toBe("PAID");
    expect(computeOwnerInvoiceStatus({ totalAmount: 791.67, paidAmount: 791.66, dueDate: due, now: later })).toBe("PARTIALLY_PAID");
  });
});

describe("the deposit settlement refuses an amount with more than two decimals", () => {
  it.each([["unpaidRent"], ["damages"], ["cleaning"], ["other"]])("a %s deduction of 100.005 is refused, never rounded", (key) => {
    expect(() => settleSecurityDeposit({ held: 500, [key]: 100.005 })).toThrow(/at most two decimals/);
  });
  it("a deduction of 100.01 is settled as typed", () => {
    expect(settleSecurityDeposit({ held: 500, damages: 100.01 })).toMatchObject({ damagesToOwner: 100.01, refundToTenant: 399.99 });
  });
});
