import { describe, expect, it } from "vitest";
import { planSupplier, planSupplierPayment, planSupplierPayout, SupplierRuleError, supplierNameKey } from "./supplier-rules";

describe("planSupplier", () => {
  it("trims the name and keeps optional phone, email, address and notes", () => {
    expect(planSupplier({ name: "  Hodan  Hardware ", phone: " 0616 ", notes: "" })).toEqual({
      name: "Hodan Hardware",
      phone: "0616",
      email: null,
      address: null,
      notes: null,
    });
    expect(planSupplier({ name: "BECO", email: " Billing@BECO.so ", address: " Maka Al Mukarama " })).toMatchObject({
      email: "billing@beco.so",
      address: "Maka Al Mukarama",
    });
  });

  it("refuses an email that is not one", () => {
    expect(() => planSupplier({ name: "BECO", email: "beco" })).toThrow(/valid email/);
  });

  it("requires a name", () => {
    expect(() => planSupplier({ name: "   " })).toThrow(SupplierRuleError);
    expect(() => planSupplier({})).toThrow("Supplier name is required");
  });

  it("refuses a name that is too long", () => {
    expect(() => planSupplier({ name: "x".repeat(121) })).toThrow("120");
  });
});

describe("supplierNameKey", () => {
  it("compares names ignoring case and spacing", () => {
    expect(supplierNameKey(" Hodan  HARDWARE")).toBe(supplierNameKey("hodan hardware"));
  });
});

describe("planSupplierPayout", () => {
  const fmt = (n: number) => `$${n.toFixed(2)}`;
  it("pays out up to what is payable, to the cent", () => {
    expect(planSupplierPayout(210.6, { amount: 150, accountId: "bank" }, fmt)).toEqual({ amount: 150, balanceAfter: 60.6 });
    expect(planSupplierPayout(60.6, { amount: 60.6, accountId: "safe" }, fmt)).toEqual({ amount: 60.6, balanceAfter: 0 });
    expect(() => planSupplierPayout(60.6, { amount: 150, accountId: "safe" }, fmt)).toThrow("The amount is more than the balance of $60.60");
  });

  it("refuses when nothing is payable, in words that fit a Supplier, not a bill", () => {
    for (const payable of [0, -5, 0.004]) {
      expect(() => planSupplierPayout(payable, { amount: 10, accountId: "bank" }, fmt)).toThrow(new SupplierRuleError("Nothing is payable to this Supplier"));
    }
  });

  it("leaves a bill payment's words as they were", () => {
    expect(() => planSupplierPayment({ status: "PAID", balance: 0 }, { amount: 10, accountId: "bank" })).toThrow("This bill is already paid");
  });
});
