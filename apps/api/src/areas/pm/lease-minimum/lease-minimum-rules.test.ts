import { describe, expect, it } from "vitest";
import { assertLeaseMeetsMinimum, DEFAULT_LEASE_MINIMUM, earliestEndFor, leaseMinimumFrom, LeaseMinimumError, validateLeaseMinimum } from "./lease-minimum-rules";

const day = (d: string) => new Date(`${d}T00:00:00Z`);

describe("the minimum lease term (brief 14 D; R10-D9 (a), D10)", () => {
  it("defaults to one month, and reads anything unreadable as the default", () => {
    expect(DEFAULT_LEASE_MINIMUM).toEqual({ length: 1, unit: "MONTHS" });
    expect(leaseMinimumFrom(null)).toEqual({ length: 1, unit: "MONTHS" });
    expect(leaseMinimumFrom({})).toEqual({ length: 1, unit: "MONTHS" });
    expect(leaseMinimumFrom({ minimumLeaseLength: 0, minimumLeaseUnit: "WEEKS" })).toEqual({ length: 1, unit: "MONTHS" });
    expect(leaseMinimumFrom({ minimumLeaseLength: 14, minimumLeaseUnit: "DAYS" })).toEqual({ length: 14, unit: "DAYS" });
  });

  it("validates what the screen saves: a whole number of months (1 to 120) or days (1 to 3660)", () => {
    expect(validateLeaseMinimum({ length: "6", unit: "MONTHS" })).toEqual({ length: 6, unit: "MONTHS" });
    expect(validateLeaseMinimum({ length: 7, unit: "DAYS" })).toEqual({ length: 7, unit: "DAYS" });
    expect(() => validateLeaseMinimum({ length: 1, unit: "WEEKS" })).toThrow(LeaseMinimumError);
    expect(() => validateLeaseMinimum({ length: 0, unit: "MONTHS" })).toThrow("between 1 and 120 months");
    expect(() => validateLeaseMinimum({ length: 121, unit: "MONTHS" })).toThrow("between 1 and 120 months");
    expect(() => validateLeaseMinimum({ length: 1.5, unit: "DAYS" })).toThrow("between 1 and 3660 days");
  });

  it("the earliest end: whole months on, the day before (inclusive end), with the 31st clamped", () => {
    expect(earliestEndFor(day("2026-03-01"), { length: 1, unit: "MONTHS" }).toISOString().slice(0, 10)).toBe("2026-03-31");
    expect(earliestEndFor(day("2026-03-15"), { length: 1, unit: "MONTHS" }).toISOString().slice(0, 10)).toBe("2026-04-14");
    expect(earliestEndFor(day("2026-01-31"), { length: 1, unit: "MONTHS" }).toISOString().slice(0, 10)).toBe("2026-02-27");
    expect(earliestEndFor(day("2026-03-01"), { length: 12, unit: "MONTHS" }).toISOString().slice(0, 10)).toBe("2027-02-28");
    expect(earliestEndFor(day("2026-03-01"), { length: 1, unit: "DAYS" }).toISOString().slice(0, 10)).toBe("2026-03-01");
    expect(earliestEndFor(day("2026-03-01"), { length: 7, unit: "DAYS" }).toISOString().slice(0, 10)).toBe("2026-03-07");
  });

  it("refuses a term shorter than the minimum, on the dates only; an open-ended lease has nothing to check", () => {
    const month = DEFAULT_LEASE_MINIMUM;
    expect(() => assertLeaseMeetsMinimum({ startDate: day("2026-03-01"), endDate: null }, month)).not.toThrow();
    expect(() => assertLeaseMeetsMinimum({ startDate: day("2026-03-01"), endDate: day("2026-03-31") }, month)).not.toThrow();
    expect(() => assertLeaseMeetsMinimum({ startDate: day("2026-03-01"), endDate: day("2026-03-30") }, month)).toThrow(LeaseMinimumError);
    expect(() => assertLeaseMeetsMinimum({ startDate: day("2026-03-01"), endDate: day("2026-03-30") }, month)).toThrow(
      "The lease is shorter than the company's minimum of 1 month: a lease from 2026-03-01 must end on or after 2026-03-31",
    );
    // the golden master's leases: twelve months, 2025-03-01 to 2026-02-28
    expect(() => assertLeaseMeetsMinimum({ startDate: day("2025-03-01"), endDate: day("2026-02-28") }, month)).not.toThrow();
    expect(() => assertLeaseMeetsMinimum({ startDate: day("2025-03-01"), endDate: day("2026-02-28") }, { length: 12, unit: "MONTHS" })).not.toThrow();
    expect(() => assertLeaseMeetsMinimum({ startDate: day("2025-03-01"), endDate: day("2026-02-27") }, { length: 12, unit: "MONTHS" })).toThrow("minimum of 12 months");
    // by the day
    expect(() => assertLeaseMeetsMinimum({ startDate: day("2026-03-01"), endDate: day("2026-03-07") }, { length: 7, unit: "DAYS" })).not.toThrow();
    expect(() => assertLeaseMeetsMinimum({ startDate: day("2026-03-01"), endDate: day("2026-03-06") }, { length: 7, unit: "DAYS" })).toThrow("minimum of 7 days");
    // the time of day never matters
    expect(() => assertLeaseMeetsMinimum({ startDate: new Date("2026-03-01T21:00:00Z"), endDate: new Date("2026-03-31T02:00:00Z") }, month)).not.toThrow();
  });
});
