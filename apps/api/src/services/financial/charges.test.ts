import { describe, expect, it } from "vitest";
import {
  allocatePaymentsChronologically,
  chargesToPaymentFields,
  invoiceChargeAmounts,
  resolveAllocation,
  storedPaymentCharges,
} from "./charges";

const rentAndDeposit = {
  includesSecurityDeposit: true,
  rentAmount: 500,
  securityDepositAmount: 300,
  totalAmount: 800,
};

const combined = {
  includesSecurityDeposit: false,
  rentAmount: 500,
  securityDepositAmount: null,
  waterAmount: 20,
  electricityAmount: 45,
  wasteAmount: 5,
  totalAmount: 570,
};

describe("invoiceChargeAmounts", () => {
  it("splits a legacy rent-only invoice with no rentAmount into rent", () => {
    expect(
      invoiceChargeAmounts({
        includesSecurityDeposit: false,
        rentAmount: null,
        securityDepositAmount: null,
        totalAmount: 400,
      }),
    ).toMatchObject({ RENT: 400, SECURITY_DEPOSIT: 0, WATER: 0 });
  });

  it("reads rent, deposit and utility charges", () => {
    expect(invoiceChargeAmounts(combined)).toEqual({
      SECURITY_DEPOSIT: 0,
      RENT: 500,
      WATER: 20,
      ELECTRICITY: 45,
      WASTE: 5,
    });
    expect(invoiceChargeAmounts(rentAndDeposit)).toMatchObject({
      RENT: 500,
      SECURITY_DEPOSIT: 300,
    });
  });

  it("treats a utility-only invoice as having no rent", () => {
    expect(
      invoiceChargeAmounts({
        includesSecurityDeposit: false,
        rentAmount: 0,
        securityDepositAmount: null,
        waterAmount: 20,
        totalAmount: 20,
      }),
    ).toMatchObject({ RENT: 0, WATER: 20 });
  });
});

describe("resolveAllocation", () => {
  it("defaults to security deposit, then rent, then utilities", () => {
    const alloc = resolveAllocation({
      amount: 600,
      charges: invoiceChargeAmounts(rentAndDeposit),
      priorPaid: undefined,
    });
    expect(alloc).toMatchObject({ SECURITY_DEPOSIT: 300, RENT: 300 });

    const utilities = resolveAllocation({
      amount: 540,
      charges: invoiceChargeAmounts(combined),
    });
    expect(utilities).toEqual({
      SECURITY_DEPOSIT: 0,
      RENT: 500,
      WATER: 20,
      ELECTRICITY: 20,
      WASTE: 0,
    });
  });

  it("continues from what earlier payments already covered", () => {
    const alloc = resolveAllocation({
      amount: 70,
      charges: invoiceChargeAmounts(combined),
      priorPaid: { SECURITY_DEPOSIT: 0, RENT: 500, WATER: 0, ELECTRICITY: 0, WASTE: 0 },
    });
    expect(alloc).toMatchObject({ RENT: 0, WATER: 20, ELECTRICITY: 45, WASTE: 5 });
  });

  it("rejects a payment larger than what the invoice still owes", () => {
    expect(() =>
      resolveAllocation({ amount: 600, charges: invoiceChargeAmounts(combined) }),
    ).toThrow("exceeds what the invoice still owes (570.00)");
  });

  it("puts a gateway overpayment on rent when overpayment is allowed", () => {
    const alloc = resolveAllocation({
      amount: 600,
      charges: invoiceChargeAmounts(combined),
      allowOverpayment: true,
    });
    expect(alloc.RENT).toBe(530);
  });

  it("caps a staff-chosen rent share at the rent still owed", () => {
    expect(() =>
      resolveAllocation({
        amount: 100,
        charges: invoiceChargeAmounts(combined),
        priorPaid: { SECURITY_DEPOSIT: 0, RENT: 450, WATER: 0, ELECTRICITY: 0, WASTE: 0 },
        requested: { RENT: 100 },
      }),
    ).toThrow("Rent allocation exceeds remaining rent due (50.00)");
  });

  it("accepts a staff-chosen split that sums to the payment", () => {
    const alloc = resolveAllocation({
      amount: 100,
      charges: invoiceChargeAmounts(combined),
      requested: { WATER: 20, RENT: 80 },
    });
    expect(alloc).toMatchObject({ WATER: 20, RENT: 80, ELECTRICITY: 0 });
  });

  it("rejects a split that does not sum to the payment", () => {
    expect(() =>
      resolveAllocation({
        amount: 100,
        charges: invoiceChargeAmounts(combined),
        requested: { WATER: 20, RENT: 50 },
      }),
    ).toThrow(/must equal payment amount/);
  });

  it("rejects allocating more than a charge still owes", () => {
    expect(() =>
      resolveAllocation({
        amount: 100,
        charges: invoiceChargeAmounts(combined),
        requested: { WATER: 100 },
      }),
    ).toThrow(/Water allocation exceeds/);
  });

  it("puts everything on rent when there is no invoice", () => {
    expect(resolveAllocation({ amount: 75, charges: null })).toMatchObject({
      RENT: 75,
      SECURITY_DEPOSIT: 0,
    });
  });
});

describe("storedPaymentCharges", () => {
  it("returns null for legacy payments with no stored split", () => {
    expect(storedPaymentCharges({ amount: 100 })).toBeNull();
  });

  it("fills the missing side of a legacy rent/deposit split", () => {
    expect(
      storedPaymentCharges({ amount: 100, allocatedRent: 60 }),
    ).toMatchObject({ RENT: 60, SECURITY_DEPOSIT: 40 });
  });

  it("round-trips through payment fields", () => {
    const charges = { SECURITY_DEPOSIT: 10, RENT: 50, WATER: 5, ELECTRICITY: 3, WASTE: 2 };
    expect(storedPaymentCharges({ amount: 70, ...chargesToPaymentFields(charges) })).toEqual(
      charges,
    );
  });
});

describe("allocatePaymentsChronologically", () => {
  it("uses stored splits and falls back to rent-first for legacy rows", () => {
    const result = allocatePaymentsChronologically(invoiceChargeAmounts(rentAndDeposit), [
      { id: "a", amount: 600 },
      { id: "b", amount: 200, allocatedRent: 0, allocatedDeposit: 200 },
    ]);
    expect(result.get("a")).toMatchObject({ RENT: 500, SECURITY_DEPOSIT: 100 });
    expect(result.get("b")).toMatchObject({ RENT: 0, SECURITY_DEPOSIT: 200 });
  });
});
