import { describe, expect, it } from "vitest";
import { normalizeJournalLines } from "./journal-rules";
import {
  planOpeningStockJournal,
  planShopAccountPaymentJournal,
  planShopSaleJournal,
  planStockAdjustmentJournal,
  planStockInJournal,
  planSupplyUsageJournal,
  stockAccountKey,
} from "./stock-posting-plans";

const balanced = (lines: unknown) => expect(() => normalizeJournalLines(lines as never[])).not.toThrow();

describe("stock posting plans", () => {
  it("each kind has its own stock account", () => {
    expect(stockAccountKey("SUPPLY")).toBe("STOCK_SUPPLIES");
    expect(stockAccountKey("SHOP_PRODUCT")).toBe("STOCK_SHOP");
  });

  it("Stock In: the stock account against the Cash & Bank Account it was paid from", () => {
    expect(planStockInJournal({ kind: "SUPPLY", totalCost: 24, paidFromAccountId: "cash" })).toEqual([
      { accountKey: "STOCK_SUPPLIES", debit: 24 },
      { cashAndBankAccountId: "cash", credit: 24 },
    ]);
    expect(planStockInJournal({ kind: "SHOP_PRODUCT", totalCost: 6.005, paidFromAccountId: "bank" })).toEqual([
      { accountKey: "STOCK_SHOP", debit: 6.01 },
      { cashAndBankAccountId: "bank", credit: 6.01 },
    ]);
    expect(planStockInJournal({ kind: "SUPPLY", totalCost: 0, paidFromAccountId: "cash" })).toBeNull();
    expect(() => planStockInJournal({ kind: "SUPPLY", totalCost: 5, paidFromAccountId: null })).toThrow();
  });

  it("Opening Stock: the stock account against Opening Balances; nothing while cost is missing", () => {
    const lines = planOpeningStockJournal({ kind: "SHOP_PRODUCT", quantityReceived: 5, costPerUnit: 0.4, costMissing: false });
    expect(lines).toEqual([
      { accountKey: "STOCK_SHOP", debit: 2 },
      { accountKey: "OPENING_BALANCES", credit: 2 },
    ]);
    balanced(lines);
    expect(planOpeningStockJournal({ kind: "SUPPLY", quantityReceived: 5, costPerUnit: 0, costMissing: true })).toBeNull();
    expect(planOpeningStockJournal({ kind: "SUPPLY", quantityReceived: 5, costPerUnit: 0, costMissing: false })).toBeNull();
  });

  describe("Supply usage", () => {
    it("is Supplies Used when not for a Maintenance Request", () => {
      expect(planSupplyUsageJournal({ totalCost: 7.5, buildingId: "b1" })).toEqual([
        { accountKey: "SUPPLIES_USED", debit: 7.5, buildingId: "b1" },
        { accountKey: "STOCK_SUPPLIES", credit: 7.5, buildingId: "b1" },
      ]);
    });

    it("is Repairs & Maintenance for a Maintenance Request", () => {
      expect(planSupplyUsageJournal({ totalCost: 3, maintenanceRequestId: "mr1", buildingId: "b1", unitId: "u1" })).toEqual([
        { accountKey: "REPAIRS_MAINTENANCE", debit: 3, buildingId: "b1", unitId: "u1" },
        { accountKey: "STOCK_SUPPLIES", credit: 3, buildingId: "b1", unitId: "u1" },
      ]);
    });

    it("charged to the Owner lowers Owner Funds Payable for that Owner (even on a Maintenance Request)", () => {
      const lines = planSupplyUsageJournal({
        totalCost: 4,
        maintenanceRequestId: "mr1",
        chargedToOwner: true,
        ownerId: "o1",
        unitId: "u1",
      });
      expect(lines).toEqual([
        { accountKey: "OWNER_FUNDS_PAYABLE", debit: 4, ownerId: "o1", unitId: "u1" },
        { accountKey: "STOCK_SUPPLIES", credit: 4, unitId: "u1" },
      ]);
      expect(() => planSupplyUsageJournal({ totalCost: 4, chargedToOwner: true })).toThrow();
    });

    it("posts nothing for a zero-cost (cost-missing) usage", () => {
      expect(planSupplyUsageJournal({ totalCost: 0 })).toBeNull();
    });
  });

  describe("Shop sale", () => {
    it("paid: Cash & Bank against Shop Sales, and batch cost to Cost of Shop Sales", () => {
      const lines = planShopSaleJournal({
        grandTotal: 9.5,
        amountPaid: 9.5,
        amountOwed: 0,
        paidIntoAccountId: "cash",
        costOfSales: 4.2,
        unitId: "u1",
      });
      expect(lines).toEqual([
        { cashAndBankAccountId: "cash", debit: 9.5, unitId: "u1" },
        { accountKey: "SHOP_SALES", credit: 9.5, unitId: "u1" },
        { accountKey: "COST_OF_SHOP_SALES", debit: 4.2, unitId: "u1" },
        { accountKey: "STOCK_SHOP", credit: 4.2, unitId: "u1" },
      ]);
      balanced(lines);
    });

    it("part paid: the paid part to Cash & Bank, the rest to Shop Receivable", () => {
      const lines = planShopSaleJournal({ grandTotal: 10, amountPaid: 4, amountOwed: 6, paidIntoAccountId: "cash", costOfSales: 5 });
      expect(lines).toEqual([
        { cashAndBankAccountId: "cash", debit: 4 },
        { accountKey: "SHOP_RECEIVABLE", debit: 6 },
        { accountKey: "SHOP_SALES", credit: 10 },
        { accountKey: "COST_OF_SHOP_SALES", debit: 5 },
        { accountKey: "STOCK_SHOP", credit: 5 },
      ]);
    });

    it("on Shop Account: all to Shop Receivable", () => {
      expect(planShopSaleJournal({ grandTotal: 3, amountPaid: 0, amountOwed: 3, costOfSales: 1 })).toEqual([
        { accountKey: "SHOP_RECEIVABLE", debit: 3 },
        { accountKey: "SHOP_SALES", credit: 3 },
        { accountKey: "COST_OF_SHOP_SALES", debit: 1 },
        { accountKey: "STOCK_SHOP", credit: 1 },
      ]);
    });

    it("income is net of discount (grandTotal), cost is the full batch cost", () => {
      // Subtotal 12, discount 2 → grandTotal 10.
      const lines = planShopSaleJournal({ grandTotal: 10, amountPaid: 10, amountOwed: 0, paidIntoAccountId: "cash", costOfSales: 8 })!;
      expect(lines.find((l) => l.accountKey === "SHOP_SALES")).toEqual({ accountKey: "SHOP_SALES", credit: 10 });
      expect(lines.find((l) => l.accountKey === "COST_OF_SHOP_SALES")).toEqual({ accountKey: "COST_OF_SHOP_SALES", debit: 8 });
    });

    it("a fully discounted sale still moves its cost; cost-missing stock moves only income", () => {
      expect(planShopSaleJournal({ grandTotal: 0, amountPaid: 0, amountOwed: 0, costOfSales: 2 })).toEqual([
        { accountKey: "COST_OF_SHOP_SALES", debit: 2 },
        { accountKey: "STOCK_SHOP", credit: 2 },
      ]);
      expect(planShopSaleJournal({ grandTotal: 5, amountPaid: 5, amountOwed: 0, paidIntoAccountId: "cash", costOfSales: 0 })).toEqual([
        { cashAndBankAccountId: "cash", debit: 5 },
        { accountKey: "SHOP_SALES", credit: 5 },
      ]);
      expect(planShopSaleJournal({ grandTotal: 0, amountPaid: 0, amountOwed: 0, costOfSales: 0 })).toBeNull();
    });

    it("refuses amounts that do not add up, or a paid sale with no account", () => {
      expect(() => planShopSaleJournal({ grandTotal: 10, amountPaid: 4, amountOwed: 5, paidIntoAccountId: "cash", costOfSales: 0 })).toThrow();
      expect(() => planShopSaleJournal({ grandTotal: 10, amountPaid: 10, amountOwed: 0, costOfSales: 0 })).toThrow();
    });
  });

  it("Shop Account payment: Cash & Bank against Shop Receivable", () => {
    expect(planShopAccountPaymentJournal({ amount: 5, paidIntoAccountId: "cash" })).toEqual([
      { cashAndBankAccountId: "cash", debit: 5 },
      { accountKey: "SHOP_RECEIVABLE", credit: 5 },
    ]);
    expect(planShopAccountPaymentJournal({ amount: 0, paidIntoAccountId: "cash" })).toBeNull();
  });

  it("Stock Adjustment: the value lost to Stock Losses, from the kind's stock account", () => {
    expect(planStockAdjustmentJournal({ kind: "SUPPLY", valueLost: 1.25 })).toEqual([
      { accountKey: "STOCK_LOSSES", debit: 1.25 },
      { accountKey: "STOCK_SUPPLIES", credit: 1.25 },
    ]);
    expect(planStockAdjustmentJournal({ kind: "SHOP_PRODUCT", valueLost: 3 })).toEqual([
      { accountKey: "STOCK_LOSSES", debit: 3 },
      { accountKey: "STOCK_SHOP", credit: 3 },
    ]);
    expect(planStockAdjustmentJournal({ kind: "SUPPLY", valueLost: 0 })).toBeNull();
  });
});
