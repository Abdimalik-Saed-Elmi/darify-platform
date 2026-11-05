import { describe, expect, it } from "vitest";
import {
  formatSaleNumber,
  mergeSaleLines,
  planShopSale,
  ShopSaleRuleError,
  type SaleProductForPlan,
} from "./shop-sale-rules";

const products: SaleProductForPlan[] = [
  { id: "p1", name: "Water", sellingPrice: 0.5 },
  { id: "p2", name: "Bread", sellingPrice: 1.25 },
];

const base = {
  paidIntoAccountId: "acc1",
  paymentMethodId: "pm1",
};

describe("mergeSaleLines", () => {
  it("combines the same product into one line, keeping first-seen order", () => {
    expect(
      mergeSaleLines([
        { productId: "p2", quantity: 1 },
        { productId: "p1", quantity: 2 },
        { productId: "p2", quantity: 0.5 },
      ]),
    ).toEqual([
      { productId: "p2", quantity: 1.5 },
      { productId: "p1", quantity: 2 },
    ]);
  });

  it("accepts itemId and string quantities from older clients", () => {
    expect(mergeSaleLines([{ itemId: "p1", quantity: "3" }])).toEqual([
      { productId: "p1", quantity: 3 },
    ]);
  });

  it("refuses an empty sale and bad lines", () => {
    expect(() => mergeSaleLines([])).toThrow("At least one line item is required");
    expect(() => mergeSaleLines(undefined)).toThrow("At least one line item is required");
    expect(() => mergeSaleLines([{ productId: "p1", quantity: 0 }])).toThrow(ShopSaleRuleError);
    expect(() => mergeSaleLines([{ quantity: 1 }])).toThrow(ShopSaleRuleError);
    expect(() => mergeSaleLines([{ productId: "p1", quantity: "abc" }])).toThrow(ShopSaleRuleError);
  });
});

describe("planShopSale", () => {
  it("prices lines from the selling price and totals them (PAID)", () => {
    const plan = planShopSale(
      {
        ...base,
        lines: [
          { productId: "p1", quantity: 3 },
          { productId: "p2", quantity: 2 },
          { productId: "p1", quantity: 1 },
        ],
        paymentStatus: "PAID",
      },
      products,
    );
    expect(plan.lines).toEqual([
      { productId: "p1", itemName: "Water", quantity: 4, unitPrice: 0.5, lineTotal: 2 },
      { productId: "p2", itemName: "Bread", quantity: 2, unitPrice: 1.25, lineTotal: 2.5 },
    ]);
    expect(plan.grandTotal).toBe(4.5);
    expect(plan.amountPaid).toBe(4.5);
    expect(plan.amountOwed).toBe(0);
    expect(plan.paidIntoAccountId).toBe("acc1");
    expect(plan.paymentMethodId).toBe("pm1");
  });

  it("rounds line totals to cents", () => {
    const plan = planShopSale(
      {
        ...base,
        lines: [{ productId: "p2", quantity: 0.333 }],
        paymentStatus: "PAID",
      },
      products,
    );
    expect(plan.lines[0].lineTotal).toBe(0.42);
    expect(plan.grandTotal).toBe(0.42);
  });

  it("part paid: more than zero and less than the total; the rest is owed", () => {
    const input = { ...base, lines: [{ productId: "p2", quantity: 4 }], paymentStatus: "PARTIAL_PAID" };
    const plan = planShopSale({ ...input, amountPaid: "2" }, products);
    expect(plan.amountPaid).toBe(2);
    expect(plan.amountOwed).toBe(3);

    for (const bad of [0, "0", -1, 5, 6, undefined, "x"]) {
      expect(() => planShopSale({ ...input, amountPaid: bad }, products)).toThrow(
        "Part paid must be more than zero and less than the total",
      );
    }
  });

  it("paid or part paid requires the Cash & Bank Account and the payment method", () => {
    const lines = [{ productId: "p1", quantity: 1 }];
    for (const paymentStatus of ["PAID", "PARTIAL_PAID"]) {
      expect(() =>
        planShopSale(
          { lines, paymentStatus, amountPaid: 0.25, paymentMethodId: "pm1" },
          products,
        ),
      ).toThrow('Choose the Cash & Bank Account it was "Paid into"');
      expect(() =>
        planShopSale(
          { lines, paymentStatus, amountPaid: 0.25, paidIntoAccountId: "acc1" },
          products,
        ),
      ).toThrow("Choose the payment method");
    }
  });

  it("Shop Account: nothing paid, all owed, no account or method kept", () => {
    const plan = planShopSale(
      {
        ...base,
        lines: [{ productId: "p2", quantity: 2 }],
        paymentStatus: "CUSTOMER_ACCOUNT",
        amountPaid: 1,
      },
      products,
    );
    expect(plan.amountPaid).toBe(0);
    expect(plan.amountOwed).toBe(2.5);
    expect(plan.paidIntoAccountId).toBeNull();
    expect(plan.paymentMethodId).toBeNull();
  });

  it("refuses an unknown payment status", () => {
    expect(() =>
      planShopSale({ ...base, lines: [{ productId: "p1", quantity: 1 }], paymentStatus: "CARD" }, products),
    ).toThrow("Invalid payment status");
  });

  it("refuses products that are missing or inactive", () => {
    expect(() =>
      planShopSale({ ...base, lines: [{ productId: "nope", quantity: 1 }], paymentStatus: "PAID" }, products),
    ).toThrow("One or more products are invalid or inactive");
  });
});

describe("formatSaleNumber", () => {
  it("pads to five digits and keeps growing past them", () => {
    expect(formatSaleNumber(1)).toBe("POS-00001");
    expect(formatSaleNumber(123456)).toBe("POS-123456");
  });
});

describe("planShopSale discount", () => {
  const cart = { ...base, lines: [{ productId: "p2", quantity: 4 }] }; // subtotal 5

  it("takes the discount off the total when the user may give one", () => {
    const plan = planShopSale({ ...cart, paymentStatus: "PAID", discount: "1.5" }, products, {
      canDiscount: true,
    });
    expect(plan).toMatchObject({ subtotal: 5, discountAmount: 1.5, grandTotal: 3.5, amountPaid: 3.5 });
  });

  it("no discount: subtotal equals total and discount is 0", () => {
    const plan = planShopSale({ ...cart, paymentStatus: "PAID" }, products);
    expect(plan).toMatchObject({ subtotal: 5, discountAmount: 0, grandTotal: 5 });
    expect(planShopSale({ ...cart, paymentStatus: "PAID", discount: 0 }, products).discountAmount).toBe(0);
  });

  it("refuses a discount from a user without permission", () => {
    expect(() =>
      planShopSale({ ...cart, paymentStatus: "PAID", discount: 1 }, products, { canDiscount: false }),
    ).toThrow("You are not allowed to give a discount");
  });

  it("refuses a negative discount or one above the subtotal", () => {
    const opts = { canDiscount: true };
    expect(() => planShopSale({ ...cart, paymentStatus: "PAID", discount: -1 }, products, opts)).toThrow(
      "Discount must be zero or more",
    );
    expect(() => planShopSale({ ...cart, paymentStatus: "PAID", discount: "x" }, products, opts)).toThrow(
      "Discount must be zero or more",
    );
    expect(() => planShopSale({ ...cart, paymentStatus: "PAID", discount: 5.01 }, products, opts)).toThrow(
      "Discount cannot be more than the subtotal",
    );
  });

  it("part paid and Shop Account work on the discounted total", () => {
    const opts = { canDiscount: true };
    expect(() =>
      planShopSale({ ...cart, paymentStatus: "PARTIAL_PAID", amountPaid: 4, discount: 1 }, products, opts),
    ).toThrow("Part paid must be more than zero and less than the total");
    expect(
      planShopSale({ ...cart, paymentStatus: "PARTIAL_PAID", amountPaid: 3, discount: 1 }, products, opts),
    ).toMatchObject({ grandTotal: 4, amountPaid: 3, amountOwed: 1 });
    expect(
      planShopSale({ lines: cart.lines, paymentStatus: "CUSTOMER_ACCOUNT", discount: 2 }, products, opts),
    ).toMatchObject({ grandTotal: 3, amountOwed: 3, discountAmount: 2 });
  });
});
