import { describe, expect, it } from "vitest";
import {
  defaultUtilitiesMonth,
  invoiceDueDate,
  monthPeriod,
  normalizeInvoiceDueDay,
  resolveUtilitiesPeriod,
} from "./invoice-dates";

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);

describe("invoiceDueDate", () => {
  it("is the Invoice Due Day of the invoice month (default the 5th)", () => {
    expect(invoiceDueDate({ invoiceMonth: d(2026, 10, 1), dueDay: null })).toEqual(d(2026, 10, 5));
    expect(invoiceDueDate({ invoiceMonth: d(2026, 10, 1), dueDay: 10 })).toEqual(d(2026, 10, 10));
  });

  it("uses the month of a mid-month (lease-anchored) period start", () => {
    expect(invoiceDueDate({ invoiceMonth: d(2026, 10, 15), dueDay: 5 })).toEqual(d(2026, 10, 5));
  });

  it("is never before the lease starts", () => {
    expect(
      invoiceDueDate({ invoiceMonth: d(2026, 10, 1), dueDay: 5, leaseStart: d(2026, 10, 12) }),
    ).toEqual(d(2026, 10, 12));
    expect(
      invoiceDueDate({ invoiceMonth: d(2026, 10, 1), dueDay: 5, leaseStart: d(2026, 3, 12) }),
    ).toEqual(d(2026, 10, 5));
  });

  it("clamps the due day to 1–28", () => {
    expect(normalizeInvoiceDueDay(31)).toBe(28);
    expect(normalizeInvoiceDueDay(0)).toBe(1);
    expect(normalizeInvoiceDueDay(undefined)).toBe(5);
    expect(invoiceDueDate({ invoiceMonth: d(2027, 2, 1), dueDay: 30 })).toEqual(d(2027, 2, 28));
  });
});

describe("utilities month", () => {
  it("defaults to the month before the invoice month", () => {
    expect(defaultUtilitiesMonth(d(2026, 10, 1))).toBe("2026-09");
    expect(defaultUtilitiesMonth(d(2027, 1, 1))).toBe("2026-12");
  });

  it("monthPeriod gives the whole calendar month", () => {
    expect(monthPeriod("2026-02")).toEqual({ periodStart: d(2026, 2, 1), periodEnd: d(2026, 2, 28) });
    expect(monthPeriod("2026-13")).toBeNull();
    expect(monthPeriod("junk")).toBeNull();
  });

  const rent = { rentPeriodStart: d(2026, 10, 1), rentPeriodEnd: d(2026, 10, 31) };

  it("an explicit month wins over the legacy mode", () => {
    expect(resolveUtilitiesPeriod({ ...rent, utilitiesMonth: "2026-07", mode: "SAME_AS_RENT" })).toEqual({
      periodStart: d(2026, 7, 1),
      periodEnd: d(2026, 7, 31),
    });
  });

  it("explicit dates win over the month", () => {
    expect(
      resolveUtilitiesPeriod({
        ...rent,
        utilitiesMonth: "2026-07",
        utilitiesPeriodStart: d(2026, 9, 10),
        utilitiesPeriodEnd: d(2026, 10, 9),
      }),
    ).toEqual({ periodStart: d(2026, 9, 10), periodEnd: d(2026, 10, 9) });
  });

  it("keeps the legacy modes for the nightly job", () => {
    expect(resolveUtilitiesPeriod({ ...rent })).toEqual({ periodStart: d(2026, 9, 1), periodEnd: d(2026, 9, 30) });
    expect(resolveUtilitiesPeriod({ ...rent, mode: "PREVIOUS_MONTH" })).toEqual({
      periodStart: d(2026, 9, 1),
      periodEnd: d(2026, 9, 30),
    });
    expect(resolveUtilitiesPeriod({ ...rent, mode: "SAME_AS_RENT" })).toEqual({
      periodStart: d(2026, 10, 1),
      periodEnd: d(2026, 10, 31),
    });
  });
});
