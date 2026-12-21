import { describe, expect, it } from "vitest";
import { apiFieldErrors, leaseContractValue, leaseDiscountProblem, leaseTermRent, rentAfterDiscount } from "./lease-discount";

describe("a lease's discount on the screens", () => {
  it("takes a percentage off the rent, and a fixed amount as money", () => {
    const lease = { rentAmount: 500, months: 12, securityDeposit: 300 };
    expect(leaseContractValue({ ...lease, discountType: "PERCENTAGE", discountAmount: 10 })).toBe(5700);
    expect(leaseContractValue({ ...lease, discountType: "FIXED", discountAmount: 100 })).toBe(6200);
    for (const discountType of ["NONE", null, undefined]) expect(leaseContractValue({ ...lease, discountType, discountAmount: 10 })).toBe(6300);
    expect(leaseContractValue({ rentAmount: 10, months: 1, discountType: "FIXED", discountAmount: 50 })).toBe(0);
  });

  it("never takes a discount off the deposit", () => {
    expect(leaseContractValue({ rentAmount: 10, months: 1, securityDeposit: 300, discountType: "FIXED", discountAmount: 50 })).toBe(300);
    expect(leaseContractValue({ rentAmount: 10, months: 1, securityDeposit: 300, discountType: "PERCENTAGE", discountAmount: 100 })).toBe(300);
  });

  it("gives the rent of one period after the discount, as it is invoiced", () => {
    const lease = { rentAmount: 500, months: 12 };
    const percent = { ...lease, discountType: "PERCENTAGE", discountAmount: 10 };
    const fixed = { ...lease, discountType: "FIXED", discountAmount: 100 };
    expect([1, 3].map((period) => rentAfterDiscount(percent, period))).toEqual([450, 1350]);
    expect([1, 3].map((period) => rentAfterDiscount(fixed, period))).toEqual([491.67, 1475.01]);
    expect([leaseTermRent(percent), leaseTermRent(fixed)]).toEqual([5400, 5900]);
    for (const discountType of ["NONE", null, undefined]) expect(rentAfterDiscount({ ...lease, discountType, discountAmount: 10 }, 1)).toBe(500);
    expect(rentAfterDiscount({ ...fixed, discountAmount: 9000 }, 1)).toBe(0);
  });

  it("stops a wrong amount before it is sent", () => {
    for (const [type, typed] of [["NONE", ""], ["NONE", "500"], ["PERCENTAGE", "0"], ["PERCENTAGE", "100"], ["FIXED", "0"], ["FIXED", "500"]]) {
      expect(leaseDiscountProblem(type, typed), `${type} ${typed}`).toBeNull();
    }
    expect(leaseDiscountProblem("PERCENTAGE", "100.5")).toContain("more than 100");
    expect(leaseDiscountProblem("PERCENTAGE", " ")).toContain("percentage");
    expect(leaseDiscountProblem("FIXED", "")).toContain("amount");
    expect(leaseDiscountProblem("FIXED", "-1")).toContain("negative");
  });

  it("reads the API's message for each field", () => {
    expect(apiFieldErrors({ discountAmount: ["Too much", "other"], rentAmount: [] })).toEqual({ discountAmount: "Too much" });
    for (const none of ["Lease not found", null, undefined, ["x"]]) expect(apiFieldErrors(none)).toEqual({});
  });
});
