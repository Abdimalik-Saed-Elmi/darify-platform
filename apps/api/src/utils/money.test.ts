import { describe, expect, it } from "vitest";
import { currencySymbol, formatMoney } from "./money";

describe("formatMoney", () => {
  it("uses the Company's currency symbol", () => {
    expect(formatMoney(1250, "USD")).toBe("$1,250.00");
    expect(formatMoney(12500, "KES")).toBe("KSh 12,500.00");
    expect(formatMoney(3.5, "kes")).toBe("KSh 3.50");
  });

  it("falls back to the ISO code for currencies without a symbol", () => {
    expect(formatMoney(10, "TZS")).toBe("TZS 10.00");
  });

  it("defaults to USD and handles negatives", () => {
    expect(formatMoney(-50, null)).toBe("-$50.00");
    expect(currencySymbol(undefined)).toBe("$");
  });
});
