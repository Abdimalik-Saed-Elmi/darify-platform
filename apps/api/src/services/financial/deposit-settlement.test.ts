import { describe, expect, it } from "vitest";
import { applyDepositToUnpaidRent, settleSecurityDeposit } from "./deposit-settlement";

describe("settleSecurityDeposit", () => {
  it("refunds the whole deposit when nothing is deducted", () => {
    expect(settleSecurityDeposit({ held: 500 })).toEqual({
      unpaidRentToOwner: 0,
      damagesToOwner: 0,
      retainedByCompany: 0,
      refundToTenant: 500,
    });
  });

  it("sends unpaid rent and damages to the owner, keeps cleaning and other, refunds the rest", () => {
    expect(
      settleSecurityDeposit({
        held: 1000,
        unpaidRent: 300,
        damages: 150,
        cleaning: 50,
        other: 25,
      }),
    ).toEqual({
      unpaidRentToOwner: 300,
      damagesToOwner: 150,
      retainedByCompany: 75,
      refundToTenant: 475,
    });
  });

  it("rejects deductions larger than the deposit held", () => {
    expect(() => settleSecurityDeposit({ held: 200, unpaidRent: 150, damages: 100 })).toThrow(
      /exceed the security deposit held \(200\.00\)/,
    );
  });

  it("treats missing or negative values as zero", () => {
    expect(
      settleSecurityDeposit({ held: 100, cleaning: null, damages: -5 }).refundToTenant,
    ).toBe(100);
  });
});

describe("applyDepositToUnpaidRent", () => {
  const invoices = [
    { invoiceId: "old", rentOwed: 200 },
    { invoiceId: "new", rentOwed: 500 },
  ];

  it("settles the oldest unpaid rent first", () => {
    expect(applyDepositToUnpaidRent(300, invoices)).toEqual([
      { invoiceId: "old", amount: 200 },
      { invoiceId: "new", amount: 100 },
    ]);
  });

  it("rejects a deduction larger than the rent still owed", () => {
    expect(() => applyDepositToUnpaidRent(800, invoices)).toThrow(
      "Unpaid rent deduction (800.00) is more than the rent still owed (700.00)",
    );
  });

  it("does nothing for a zero deduction", () => {
    expect(applyDepositToUnpaidRent(0, invoices)).toEqual([]);
  });
});
