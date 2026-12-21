/**
 * MONEY TYPED ON EVERY OTHER ROUTE IS IN CENTS (pure rules and schemas). An amount with more than two decimals is
 * refused, never rounded; a cent is still accepted. The same refusals through each route, with nothing written, on
 * real databases: src/test-support/money-cents-cases.ts.
 */
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { planSupplierBill, planSupplierPayment, planSupplierPayout } from "@/services/supplier/supplier-rules";
import { planDiscount, planShopSale } from "@/services/shop/shop-sale-rules";
import { planShopAccountPayment } from "@/services/shop/shop-account-rules";
import { planBulkBillPayment, planBulkUtilityBill } from "@/services/utility/bulk-utility-bill-rules";
import { planManualJournal } from "@/services/books/posting-plans";
import { planOpeningBalances, type OpeningLineDraft } from "@/services/books/opening-balances-rules";
import {
  accountOpeningBalanceSchema,
  bankDepositCreateSchema,
  invoiceCreateSchema,
  invoiceUpdateSchema,
  paymentCreateSchema,
} from "@/validation/admin/financial/FinancialValidation";
import { ownerInvoiceCreateSchema, ownerInvoicePaymentCreateSchema } from "@/validation/admin/financial/OwnerInvoiceValidation";
import { ownerPayoutSchema, ownerTopUpSchema } from "@/validation/admin/owner/OwnerFinanceValidation";
import {
  advanceCreateSchema,
  allowanceCreateSchema,
  allowanceUpdateSchema,
  deductionCreateSchema,
  payrollLineUpdateSchema,
  salaryStructureCreateSchema,
  salaryStructureUpdateSchema,
} from "@/validation/admin/hrm/HrmValidation";
import { leaseCreateSchema } from "@/validation/admin/lease/LeaseValidation";
import { moneyEditValue } from "@/validation/admin/unit-type/UnitTypeValidation";
import {
  utilityBillBulkCreateSchema,
  utilityBillCreateSchema,
  utilityBillMarkPaidSchema,
  utilityBillUpdateSchema,
} from "@/validation/utility/UtilityValidation";

const TWO = /at most two decimals/;
const ID = "507f1f77bcf86cd799439011";
const now = new Date(Date.UTC(2025, 2, 15));

describe("pure rules refuse a third decimal, never round it", () => {
  it("a Supplier Bill, a payment on one and a payout", () => {
    expect(() => planSupplierBill({ description: "Paint", amount: 100.005, categoryId: "c" }, now)).toThrow(TWO);
    expect(() => planSupplierPayment({ status: "UNPAID", balance: 200 }, { amount: 10.005, accountId: "a" })).toThrow(TWO);
    expect(() => planSupplierPayout(200, { amount: "10.005", accountId: "a" })).toThrow(TWO);
    expect(planSupplierBill({ description: "Paint", amount: 100.01, categoryId: "c" }, now).totalAmount).toBe(100.01);
    expect(planSupplierPayment({ status: "UNPAID", balance: 200 }, { amount: 10.01, accountId: "a" })).toEqual({ amount: 10.01, balanceAfter: 189.99 });
  });

  it("a Shop sale's discount and part paid, and a Shop Account payment", () => {
    expect(() => planDiscount(1.005, 10, true)).toThrow(TWO);
    expect(planDiscount(1.01, 10, true)).toBe(1.01);
    const products = [{ id: "p", name: "Water", sellingPrice: 5 }];
    const sale = { lines: [{ productId: "p", quantity: 2 }], paidIntoAccountId: "a", paymentMethodId: "m" };
    expect(() => planShopSale({ ...sale, paymentStatus: "PARTIAL_PAID", amountPaid: 1.005 }, products)).toThrow(TWO);
    expect(planShopSale({ ...sale, paymentStatus: "PARTIAL_PAID", amountPaid: 1.01 }, products).amountOwed).toBe(8.99);
    const pay = { balance: 10, paidIntoAccountId: "a", paymentMethodId: "m", now };
    expect(() => planShopAccountPayment({ ...pay, amount: 1.005 })).toThrow(TWO);
    expect(planShopAccountPayment({ ...pay, amount: 1.01 }).amount).toBe(1.01);
  });

  it("a Bulk Utility Bill's typed total and a payment on one", () => {
    const provider = { type: "WASTE" as const, buyingRate: null, isOwnCompanyUtility: true };
    const bill = { periodStart: new Date(Date.UTC(2025, 1, 1)), periodEnd: new Date(Date.UTC(2025, 1, 28)) };
    expect(() => planBulkUtilityBill(provider as never, { ...bill, totalAmount: 100.005 } as never, now)).toThrow(TWO);
    expect(() => planBulkBillPayment({ status: "UNPAID", balance: 100 }, { amount: 10.005, accountId: "a" })).toThrow(TWO);
    expect(planBulkBillPayment({ status: "UNPAID", balance: 100 }, { amount: 10.01, accountId: "a" })).toEqual({ amount: 10.01, balanceAfter: 89.99 });
  });

  it("a Manual Journal line and an Opening Balance line", () => {
    const journal = (amount: number) => planManualJournal(
      { date: "2025-03-04", memo: "Correction", lines: [{ ledgerAccountId: "x", debit: amount }, { ledgerAccountId: "y", credit: amount }] },
      { now },
    );
    expect(() => journal(100.005)).toThrow(TWO);
    expect(journal(100.01).lines.map((l) => l.debit + l.credit)).toEqual([100.01, 100.01]);
    const draft: OpeningLineDraft = { key: "RENT_RECEIVABLE", label: "Rent receivable", group: "ASSET", side: "DEBIT", ref: { accountKey: "RENT_RECEIVABLE" }, amount: 0 } as OpeningLineDraft;
    expect(() => planOpeningBalances([draft], { RENT_RECEIVABLE: 100.005 })).toThrow(TWO);
  });
});

/** The schema refuses the value with the shared rule's words, and accepts the same field at two decimals. */
const refuses = (schema: z.ZodType, ok: Record<string, unknown>, bad: Record<string, unknown>) => {
  const answer = schema.safeParse({ ...ok, ...bad });
  expect(answer.success, JSON.stringify(bad)).toBe(false);
  expect(JSON.stringify(answer.error?.issues)).toMatch(TWO);
  expect(schema.safeParse(ok).success, JSON.stringify(schema.safeParse(ok).error?.issues)).toBe(true);
};

describe("an edit keeps the stored figure sent back unchanged, and refuses a newly typed third decimal (moneyEditValue)", () => {
  it("in cents: taken as sent", () => {
    expect(moneyEditValue(300.01, 300)).toBe(300.01);
    expect(moneyEditValue(0, null)).toBe(0);
  });
  it("the stored figure with its float tail, sent back: the stored figure is kept", () => {
    const tail = 500 + 291.67;
    expect(moneyEditValue(tail, tail)).toBe(tail);
    expect(moneyEditValue(791.6700000000002, tail)).toBe(tail);
  });
  it("a newly typed third decimal is refused, even when it is the stored figure once rounded to cents", () => {
    expect(moneyEditValue(300.005, 300)).toBeNull();
    expect(moneyEditValue(300.004, 300)).toBeNull();
    expect(moneyEditValue(791.674, 500 + 291.67)).toBeNull();
    expect(moneyEditValue(1.005, null)).toBeNull();
    expect(moneyEditValue(Number.NaN, Number.NaN)).toBeNull();
  });
});

describe("the route schemas refuse a third decimal (strictMoneyAround)", () => {
  const pay = { invoiceId: "i", tenantId: "t", amount: 100, paymentMethodId: "m", accountId: "a", paymentMonth: "2025-03", paidAt: "2025-03-10" };
  it("a Payment's discountValue; its billedAmount is read from the stored total, so a float tail passes", () => {
    refuses(paymentCreateSchema, { ...pay, discountValue: 1.01 }, { discountValue: "1.005" });
    expect(paymentCreateSchema.safeParse({ ...pay, billedAmount: 500 + 291.67 }).success).toBe(true);
  });
  it("an Invoice's rent on create; an edit is judged against the stored figures (moneyEditValue)", () => {
    const inv = { tenantId: "t", unitId: "u", includeRent: true, rentAmount: 300, dueDate: "2025-04-05", periodStartDate: "2025-04-01", periodEndDate: "2025-04-30" };
    refuses(invoiceCreateSchema, inv, { rentAmount: 300.005 });
    expect(invoiceUpdateSchema.safeParse({ rentAmount: 500 + 291.67, totalAmount: 500 + 291.67 }).success).toBe(true);
  });
  it("a Lease's rent and security deposit on create", () => {
    const lease = { startDate: "2025-04-01", rentAmount: 300, securityDeposit: 300, tenants: [{ tenantId: "t" }] };
    refuses(leaseCreateSchema, lease, { rentAmount: 300.005 });
    refuses(leaseCreateSchema, lease, { securityDeposit: "100.005" });
  });
  it("a Transfer and a Cash & Bank Account's opening balance", () => {
    refuses(bankDepositCreateSchema, { amount: 100.01, depositedAt: "2025-03-10", fromAccountId: "a", toAccountId: "b" }, { amount: 100.005 });
    refuses(accountOpeningBalanceSchema, { openingBalance: 100.01, openingDate: "2025-01-01" }, { openingBalance: 100.005 });
  });
  it("an Owner Invoice's payment and line, an Owner top-up and payout", () => {
    refuses(ownerInvoicePaymentCreateSchema, { amount: 1.01, source: "OWNER_BALANCE" }, { amount: 1.005 });
    refuses(ownerInvoiceCreateSchema, { ownerId: ID, month: "2025-03", lines: [{ unitId: ID, rate: 25.01 }] }, { lines: [{ unitId: ID, rate: 25.005 }] });
    refuses(ownerTopUpSchema, { amount: 100.01, accountId: "a" }, { amount: 100.005 });
    refuses(ownerPayoutSchema, { amount: 100.01, accountId: "a" }, { amount: "100.005" });
  });
  it("payroll: allowances, deductions, salary structures, advances, a payroll line", () => {
    refuses(allowanceCreateSchema, { name: "Transport", amount: 10.01 }, { amount: 10.005 });
    refuses(allowanceUpdateSchema, { amount: 10.01 }, { amount: 10.005 });
    refuses(deductionCreateSchema, { name: "Loan", amount: 10.01 }, { amount: 10.005 });
    refuses(salaryStructureCreateSchema, { employeeId: "e", basicSalary: 500.01, effectiveFrom: "2025-01-01" }, { basicSalary: 500.005 });
    refuses(salaryStructureUpdateSchema, { basicSalary: 500.01 }, { basicSalary: 500.005 });
    refuses(advanceCreateSchema, { employeeId: "e", accountId: "a", amount: 50.01, requestDate: "2025-03-01" }, { amount: 50.005 });
    const line = { basicSalary: 500, allowanceBreakdown: [], deductionBreakdown: [] };
    refuses(payrollLineUpdateSchema, line, { basicSalary: 500.005 });
    refuses(payrollLineUpdateSchema, line, { advanceDeduction: 1.005 });
    refuses(payrollLineUpdateSchema, line, { deductionBreakdown: [{ id: "d", name: "Loan", amount: 1.005 }] });
  });
  it("the utility portal: a bill's fixed fee and brought-forward balance, and a bill marked paid", () => {
    refuses(utilityBillCreateSchema, { unitId: "u", fixedAmount: 5.01 }, { fixedAmount: 5.005 });
    refuses(utilityBillBulkCreateSchema, { bills: [{ unitId: "u", previousBalance: 5.01 }] }, { bills: [{ unitId: "u", previousBalance: 5.005 }] });
    refuses(utilityBillUpdateSchema, { previousBalance: 5.01 }, { previousBalance: 5.005 });
    refuses(utilityBillMarkPaidSchema, { amount: 5.01, method: "CASH" }, { amount: 5.005 });
  });
});
