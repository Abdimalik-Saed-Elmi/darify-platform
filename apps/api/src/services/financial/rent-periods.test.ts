import { describe, expect, it } from "vitest";
import {
  findCoveringInvoice,
  findInvoiceForScheduleMonth,
  invoiceRentPeriods,
  mergeRentPeriods,
  parseRentPeriods,
  rentPaidForPeriod,
  rentPeriodsClash,
  serializeRentPeriods,
  type RentCoverageInvoice,
  type RentPeriod,
} from "./rent-periods";

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
const month = (y: number, m: number) => ({ periodStart: d(y, m, 1), periodEnd: new Date(y, m, 0) });
const localKey = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`;

function period(y: number, m: number, amount: number, kind: RentPeriod["kind"]): RentPeriod {
  return { ...month(y, m), amount, kind };
}

function invoice(over: Partial<RentCoverageInvoice> & { id: string }): RentCoverageInvoice {
  return {
    invoiceNumber: over.id.toUpperCase(),
    periodStartDate: d(2026, 9, 1),
    periodEndDate: d(2026, 9, 30),
    rentAmount: 500,
    rentPeriods: null,
    isUtilityOnly: false,
    status: "PENDING",
    ...over,
  };
}

describe("mergeRentPeriods", () => {
  it("puts back rent and the current month on one invoice: sum and span", () => {
    const merged = mergeRentPeriods([
      period(2026, 10, 500, "CURRENT"),
      period(2026, 8, 500, "BACK_RENT"),
      period(2026, 9, 300, "BACK_RENT"),
    ])!;
    expect(merged.rentAmount).toBe(1300);
    expect(merged.periodStart).toEqual(d(2026, 8, 1));
    expect(merged.periodEnd).toEqual(d(2026, 10, 31));
    expect(merged.periods.map((p) => p.kind)).toEqual(["BACK_RENT", "BACK_RENT", "CURRENT"]);
  });

  it("covers only the arrears months when only back rent is billed", () => {
    const merged = mergeRentPeriods([period(2026, 8, 500, "BACK_RENT"), period(2026, 9, 500, "BACK_RENT")])!;
    expect(merged.periodStart).toEqual(d(2026, 8, 1));
    expect(merged.periodEnd).toEqual(d(2026, 9, 30));
    expect(merged.rentAmount).toBe(1000);
  });

  it("returns null when there is no rent to bill", () => {
    expect(mergeRentPeriods([])).toBeNull();
    expect(mergeRentPeriods([period(2026, 8, 0, "BACK_RENT")])).toBeNull();
  });
});

describe("serialize / parse", () => {
  it("round-trips stored rent periods", () => {
    const periods = [period(2026, 8, 500, "BACK_RENT"), { ...period(2026, 9, 500, "CURRENT"), dueDate: d(2026, 9, 5) }];
    const parsed = parseRentPeriods(JSON.parse(JSON.stringify(serializeRentPeriods(periods))))!;
    expect(parsed).toHaveLength(2);
    expect(parsed[0].periodStart).toEqual(d(2026, 8, 1));
    expect(parsed[1].dueDate).toEqual(d(2026, 9, 5));
    expect(parsed[1].kind).toBe("CURRENT");
  });

  it("keeps what a line was billed under, and drops what does not hold it", () => {
    const billed = { ...period(2026, 9, 491.67, "CURRENT"), fullRent: 500, discountType: "FIXED", discountAmount: 100 };
    const [kept] = parseRentPeriods(JSON.parse(JSON.stringify(serializeRentPeriods([billed]))))!;
    expect(kept).toMatchObject({ amount: 491.67, fullRent: 500, discountType: "FIXED", discountAmount: 100 });
    const [junk] = parseRentPeriods([{ periodStart: "2026-09-01", periodEnd: "2026-09-30", amount: 500, fullRent: "500", discountType: 7, discountAmount: null }])!;
    expect(Object.keys(junk).sort()).toEqual(["amount", "dueDate", "kind", "periodEnd", "periodStart"]);
  });

  it("treats null / empty / junk as no stored periods", () => {
    expect(parseRentPeriods(null)).toBeNull();
    expect(parseRentPeriods([])).toBeNull();
    expect(parseRentPeriods([{ periodStart: "nope" }])).toBeNull();
  });
});

describe("rentPeriodsClash", () => {
  it("same period clashes", () => {
    expect(rentPeriodsClash(month(2026, 9), month(2026, 9))).toBe(true);
  });
  it("overlapping periods clash (calendar vs lease-anchored)", () => {
    expect(rentPeriodsClash(month(2026, 9), { periodStart: d(2026, 9, 15), periodEnd: d(2026, 10, 14) })).toBe(true);
  });
  it("adjacent months and a shared boundary day do not clash", () => {
    expect(rentPeriodsClash(month(2026, 8), month(2026, 9))).toBe(false);
    expect(rentPeriodsClash({ periodStart: d(2026, 8, 1), periodEnd: d(2026, 9, 1) }, month(2026, 9))).toBe(false);
  });
});

describe("invoiceRentPeriods / findCoveringInvoice", () => {
  const combined = invoice({
    id: "inv-combined",
    periodStartDate: d(2026, 8, 1),
    periodEndDate: d(2026, 10, 31),
    rentAmount: 1500,
    rentPeriods: serializeRentPeriods([
      period(2026, 8, 500, "BACK_RENT"),
      period(2026, 9, 500, "BACK_RENT"),
      period(2026, 10, 500, "CURRENT"),
    ]),
  });

  it("every rent period on a combined invoice counts as invoiced", () => {
    expect(findCoveringInvoice([combined], month(2026, 8))?.id).toBe("inv-combined");
    expect(findCoveringInvoice([combined], month(2026, 9))?.id).toBe("inv-combined");
    expect(findCoveringInvoice([combined], month(2026, 10))?.id).toBe("inv-combined");
    expect(findCoveringInvoice([combined], month(2026, 11))).toBeNull();
  });

  it("only covers the months actually billed, not the gaps in its span", () => {
    const gap = invoice({
      id: "inv-gap",
      periodStartDate: d(2026, 8, 1),
      periodEndDate: d(2026, 10, 31),
      rentPeriods: serializeRentPeriods([period(2026, 8, 500, "BACK_RENT"), period(2026, 10, 500, "CURRENT")]),
    });
    expect(findCoveringInvoice([gap], month(2026, 9))).toBeNull();
  });

  it("an older invoice (no rentPeriods) covers its own period", () => {
    const old = invoice({ id: "old" });
    expect(invoiceRentPeriods(old)).toHaveLength(1);
    expect(findCoveringInvoice([old], month(2026, 9))?.id).toBe("old");
    expect(findCoveringInvoice([old], month(2026, 10))).toBeNull();
  });

  it("utility-only, cancelled and no-rent invoices cover no rent period", () => {
    expect(findCoveringInvoice([invoice({ id: "u", isUtilityOnly: true })], month(2026, 9))).toBeNull();
    expect(findCoveringInvoice([invoice({ id: "c", status: "CANCELLED" })], month(2026, 9))).toBeNull();
    expect(findCoveringInvoice([invoice({ id: "dep", rentAmount: 0 })], month(2026, 9))).toBeNull();
  });

  it("legacy invoices with no stored rent amount still cover their period", () => {
    expect(findCoveringInvoice([invoice({ id: "legacy", rentAmount: null })], month(2026, 9))?.id).toBe("legacy");
  });
});

describe("findInvoiceForScheduleMonth / rentPaidForPeriod", () => {
  const combined = invoice({
    id: "inv",
    periodStartDate: d(2026, 8, 1),
    periodEndDate: d(2026, 10, 31),
    rentAmount: 1500,
    rentPeriods: serializeRentPeriods([
      period(2026, 8, 500, "BACK_RENT"),
      period(2026, 9, 500, "BACK_RENT"),
      period(2026, 10, 500, "CURRENT"),
    ]),
  });

  it("matches a schedule period to the rent line of its month", () => {
    const hit = findInvoiceForScheduleMonth([combined], d(2026, 9, 1), "Africa/Mogadishu")!;
    expect(hit.invoice.id).toBe("inv");
    expect(hit.index).toBe(1);
    expect(hit.period.kind).toBe("BACK_RENT");
    expect(findInvoiceForScheduleMonth([combined], d(2026, 11, 1), "Africa/Mogadishu")).toBeNull();
  });

  it("collected rent settles the oldest period first", () => {
    const periods = invoiceRentPeriods(combined);
    expect(rentPaidForPeriod(periods, 0, 700)).toBe(500);
    expect(rentPaidForPeriod(periods, 1, 700)).toBe(200);
    expect(rentPaidForPeriod(periods, 2, 700)).toBe(0);
    expect(rentPaidForPeriod(periods, 2, 1500)).toBe(500);
  });

  it("a single-period invoice takes all its collected rent", () => {
    expect(rentPaidForPeriod(invoiceRentPeriods(invoice({ id: "x", rentAmount: null })), 0, 450)).toBe(450);
  });
});
