import { describe, expect, it } from "vitest";
import { normalizeJournalLines } from "./journal-rules";
import {
  planBulkUtilityBillJournal,
  planBulkUtilityBillPaymentCancellationEntries,
  planBulkUtilityBillPaymentEntries,
  planBulkUtilityBillPaymentJournal,
} from "./utility-posting-plans";

describe("utility posting plans", () => {
  it("a bill posts Utility Purchases against Owed to Suppliers, per Building", () => {
    const lines = planBulkUtilityBillJournal({ totalAmount: 3000, buildingId: "b1" });
    expect(lines).toEqual([
      { accountKey: "UTILITY_PURCHASES", debit: 3000, buildingId: "b1" },
      { accountKey: "OWED_TO_UTILITY_PROVIDERS", credit: 3000, buildingId: "b1" },
    ]);
    expect(() => normalizeJournalLines(lines!)).not.toThrow();
  });

  it("a payment posts Owed to Suppliers against the Cash & Bank Account", () => {
    const lines = planBulkUtilityBillPaymentJournal({ amount: 1000.005, accountId: "cash", buildingId: "b1" });
    expect(lines).toEqual([
      { accountKey: "OWED_TO_UTILITY_PROVIDERS", debit: 1000.01, buildingId: "b1" },
      { cashAndBankAccountId: "cash", credit: 1000.01, buildingId: "b1" },
    ]);
  });

  it("nothing to post for zero amounts", () => {
    expect(planBulkUtilityBillJournal({ totalAmount: 0 })).toBeNull();
    expect(planBulkUtilityBillPaymentJournal({ amount: 0, accountId: "cash" })).toBeNull();
  });

  it("cash: payment takes money out, cancel puts it back", () => {
    expect(planBulkUtilityBillPaymentEntries({ accountId: "cash", amount: 50 })).toEqual([
      { accountId: "cash", type: "DEBIT", amount: 50 },
    ]);
    expect(planBulkUtilityBillPaymentCancellationEntries({ accountId: "cash", amount: 50 })).toEqual([
      { accountId: "cash", type: "CREDIT", amount: 50 },
    ]);
  });
});
