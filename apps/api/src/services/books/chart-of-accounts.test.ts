import { describe, expect, it } from "vitest";
import {
  CHART_GROUPS,
  connectedToLabel,
  DEFAULT_CHART,
  ledgerAccountUniqueKey,
  matchBuiltInExpenseAccount,
  nextAccountCode,
  OFFERED_EXPENSE_CATEGORY_KEYS,
  planChartRenames,
  planChartSeed,
  planLedgerAccountInput,
  SYSTEM_ACCOUNT,
} from "./chart-of-accounts";

describe("chart renames (version 3)", () => {
  const accounts = [
    { id: "a1", systemKey: "RENT_RECEIVABLE", name: "Rent Receivable" },
    { id: "a2", systemKey: "OWED_TO_UTILITY_PROVIDERS", name: "Utility bills owed" },
    { id: "a3", systemKey: "RENT_INCOME", name: "Rent Income" },
  ];
  it("renames built-in accounts still on their old default name, keeping a Company's own rename", () => {
    expect(planChartRenames(2, accounts)).toEqual([{ id: "a1", name: "Tenant Receivable" }]);
  });
  it("does nothing for a Company already on version 3", () => {
    expect(planChartRenames(3, accounts)).toEqual([]);
  });
});

describe("chart renames (version 5: Utility to Service, Brief 16 U3)", () => {
  const accounts = [
    { id: "u1", systemKey: "UTILITY_INCOME", name: "Utility Income" },
    { id: "u2", systemKey: "UTILITY_PURCHASES", name: "Utility Purchases" },
    { id: "u3", systemKey: "UNCOLLECTED_SUPPLIER_UTILITY", name: "Uncollected Supplier Utility" },
  ];
  it("renames the two accounts still on their old default name, and nothing else", () => {
    expect(planChartRenames(4, accounts)).toEqual([
      { id: "u1", name: "Service Income" },
      { id: "u2", name: "Service Purchases" },
    ]);
  });
  it("keeps a Company's own rename", () => {
    const own = [{ id: "u1", systemKey: "UTILITY_INCOME", name: "Water and power income" }, accounts[1]];
    expect(planChartRenames(4, own)).toEqual([{ id: "u2", name: "Service Purchases" }]);
  });
  it("does nothing for a Company already on version 5", () => {
    expect(planChartRenames(5, accounts)).toEqual([]);
  });
  it("changes no key, code or kind of the two accounts", () => {
    expect(DEFAULT_CHART.find((a) => a.key === "UTILITY_INCOME")).toMatchObject({ code: "4300", kind: "REVENUE", name: "Service Income" });
    expect(DEFAULT_CHART.find((a) => a.key === "UTILITY_PURCHASES")).toMatchObject({ code: "5400", kind: "EXPENSE", name: "Service Purchases" });
  });
});

describe("default Chart of Accounts", () => {
  it("has every account from the ticket, each with a unique key and code", () => {
    const names = DEFAULT_CHART.map((a) => a.name);
    for (const n of [
      "Tenant Receivable",
      "Owner Receivable",
      "Shop Receivable",
      "Stock – Supplies",
      "Stock – Shop",
      "Security Deposits Held",
      "Owner Funds Payable",
      "Owed to Suppliers",
      "Loans",
      "Capital",
      "Opening Balances",
      "Retained Earnings",
      "Rent Income",
      "Service Fee Income",
      "Owner Service Charge Income",
      "Service Income",
      "Shop Sales",
      "Other Income",
      "Cost of Shop Sales",
      "Supplies Used",
      "Repairs & Maintenance",
      "Salaries",
      "Service Purchases",
      "Office",
      "Stock Losses",
      "Other Expenses",
    ]) {
      expect(names).toContain(n);
    }
    expect(new Set(DEFAULT_CHART.map((a) => a.key)).size).toBe(DEFAULT_CHART.length);
    expect(new Set(DEFAULT_CHART.map((a) => a.code)).size).toBe(DEFAULT_CHART.length);
  });

  it("codes follow the kind ranges (1 assets … 5 expenses)", () => {
    const first = { ASSET: "1", LIABILITY: "2", EQUITY: "3", REVENUE: "4", EXPENSE: "5" };
    for (const a of DEFAULT_CHART) expect(a.code.startsWith(first[a.kind])).toBe(true);
  });

  it("every built-in names what fills it", () => {
    for (const a of DEFAULT_CHART) expect(a.connectedTo.length).toBeGreaterThan(3);
    const byKey = Object.fromEntries(DEFAULT_CHART.map((a) => [a.key, a]));
    expect(byKey[SYSTEM_ACCOUNT.RENT_RECEIVABLE].connectedTo).toBe("Invoices (rent, Security Deposits, Utility Charges) and Payments");
    expect(byKey[SYSTEM_ACCOUNT.SALARIES].connectedTo).toBe("Payroll");
    expect(byKey[SYSTEM_ACCOUNT.LOANS].connectedTo).toBe("Manual entry only");
  });

  it("offers only general built-in expense accounts as Expense Categories", () => {
    for (const key of OFFERED_EXPENSE_CATEGORY_KEYS) {
      expect(DEFAULT_CHART.find((a) => a.key === key)?.kind).toBe("EXPENSE");
    }
    expect(OFFERED_EXPENSE_CATEGORY_KEYS).not.toContain(SYSTEM_ACCOUNT.COST_OF_SHOP_SALES);
  });

  it("groups in statement order", () => {
    expect(CHART_GROUPS.map((g) => g.kind)).toEqual([
      "ASSET",
      "LIABILITY",
      "EQUITY",
      "REVENUE",
      "EXPENSE",
    ]);
  });
});

describe("planChartSeed", () => {
  it("creates every built-in and a Ledger Account per Cash & Bank Account", () => {
    const plan = planChartSeed("c1", { existing: [], cashAndBankAccountIds: ["a1", "a2"] });
    expect(plan.filter((p) => p.systemKey)).toHaveLength(DEFAULT_CHART.length);
    const cash = plan.filter((p) => p.cashAndBankAccountId);
    expect(cash.map((p) => p.uniqueKey)).toEqual(["c1:cash:a1", "c1:cash:a2"]);
    expect(cash.every((p) => p.kind === "ASSET" && p.isBuiltIn)).toBe(true);
  });

  it("is idempotent: nothing to create the second time", () => {
    const first = planChartSeed("c1", { existing: [], cashAndBankAccountIds: ["a1"] });
    expect(
      planChartSeed("c1", { existing: first.map((p) => p.uniqueKey), cashAndBankAccountIds: ["a1"] }),
    ).toEqual([]);
  });

  it("only adds what is missing (a new Cash & Bank Account)", () => {
    const first = planChartSeed("c1", { existing: [], cashAndBankAccountIds: ["a1"] });
    const next = planChartSeed("c1", {
      existing: first.map((p) => p.uniqueKey),
      cashAndBankAccountIds: ["a1", "a9"],
    });
    expect(next.map((p) => p.uniqueKey)).toEqual(["c1:cash:a9"]);
  });

  it("unique keys", () => {
    expect(ledgerAccountUniqueKey("c1", { systemKey: "LOANS" })).toBe("c1:LOANS");
    expect(ledgerAccountUniqueKey("c1", { cashAndBankAccountId: "a" })).toBe("c1:cash:a");
  });
});

describe("connectedToLabel", () => {
  it("built-ins name their source", () => {
    expect(connectedToLabel({ systemKey: "OWED_TO_UTILITY_PROVIDERS", kind: "LIABILITY" })).toBe(
      "Supplier Bills, Bulk Utility Bills, Suppliers' utility share collected, and Supplier payouts",
    );
  });
  it("Cash & Bank ledger accounts name the Cash & Bank Account", () => {
    expect(
      connectedToLabel({ kind: "ASSET", cashAndBankAccountId: "a1" }, { cashAndBankName: "Salaam Bank" }),
    ).toBe("Cash & Bank Account “Salaam Bank”");
  });
  it("Company-added accounts connect by kind", () => {
    expect(connectedToLabel({ kind: "EXPENSE" })).toBe("Expense Categories");
    expect(connectedToLabel({ kind: "REVENUE" })).toBe("Income types");
    expect(connectedToLabel({ kind: "ASSET" })).toBe("Manual Journals only");
    expect(connectedToLabel({ kind: "LIABILITY" })).toBe("Manual Journals only");
    expect(connectedToLabel({ kind: "EQUITY" })).toBe("Manual Journals only");
  });
});

describe("matchBuiltInExpenseAccount (linking existing Expense Categories)", () => {
  it("maps common names to the built-in expense accounts", () => {
    expect(matchBuiltInExpenseAccount("Repairs")).toBe("REPAIRS_MAINTENANCE");
    expect(matchBuiltInExpenseAccount(" maintenance ")).toBe("REPAIRS_MAINTENANCE");
    expect(matchBuiltInExpenseAccount("Repairs & Maintenance")).toBe("REPAIRS_MAINTENANCE");
    expect(matchBuiltInExpenseAccount("Salaries")).toBe("SALARIES");
    expect(matchBuiltInExpenseAccount("wages")).toBe("SALARIES");
    expect(matchBuiltInExpenseAccount("Office supplies")).toBe("OFFICE");
    expect(matchBuiltInExpenseAccount("Misc")).toBe("OTHER_EXPENSES");
  });
  it("leaves anything else to become its own expense Ledger Account", () => {
    expect(matchBuiltInExpenseAccount("Electricity")).toBeNull();
    expect(matchBuiltInExpenseAccount("Security guards")).toBeNull();
  });
});

describe("nextAccountCode", () => {
  it("takes the next free code in the kind's range, in steps of 10", () => {
    expect(nextAccountCode("EXPENSE", ["5000", "5100", "5900"])).toBe("5910");
    expect(nextAccountCode("REVENUE", [])).toBe("4000");
    expect(nextAccountCode("LIABILITY", ["2300", "x", null, "5000"])).toBe("2310");
  });
});

describe("planLedgerAccountInput", () => {
  it("trims and checks name and kind", () => {
    expect(planLedgerAccountInput({ name: "  Guards ", kind: "EXPENSE" })).toEqual({
      name: "Guards",
      kind: "EXPENSE",
    });
    expect(() => planLedgerAccountInput({ name: " ", kind: "EXPENSE" })).toThrow(/name/);
    expect(() => planLedgerAccountInput({ name: "X", kind: "STUFF" })).toThrow(/kind/);
    expect(() => planLedgerAccountInput({ name: "x".repeat(81), kind: "ASSET" })).toThrow(/80/);
  });
});
