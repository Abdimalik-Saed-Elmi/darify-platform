import { describe, expect, it } from "vitest";
import { planSupplier, SupplierRuleError, supplierNameKey } from "./supplier-rules";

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
