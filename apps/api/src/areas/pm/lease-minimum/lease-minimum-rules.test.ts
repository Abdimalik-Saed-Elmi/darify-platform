import { describe, expect, it } from "vitest";
import {
  assertLeaseMeetsMinimum,
  DEFAULT_LEASE_MINIMUM,
  earliestEndFor,
  LEASE_MINIMUM_DESCRIPTION,
  leaseMinimumFrom,
  LeaseMinimumError,
  validateLeaseMinimum,
} from "./lease-minimum-rules";

const day = (d: string) => new Date(`${d}T00:00:00Z`);
const months = (n: number) => ({ months: n });

describe("the minimum lease term (brief 14 D; R10-D9 (a), D10; brief 15 C, R10-R7 (a))", () => {
  it("defaults to one month, and reads anything unreadable as the default", () => {
    expect(DEFAULT_LEASE_MINIMUM).toEqual({ months: 1 });
    expect(leaseMinimumFrom(null)).toEqual({ months: 1 });
    expect(leaseMinimumFrom({})).toEqual({ months: 1 });
    expect(leaseMinimumFrom({ minimumLeaseLength: 0 })).toEqual({ months: 1 });
    expect(leaseMinimumFrom({ minimumLeaseLength: 6 })).toEqual({ months: 6 });
  });

  it("R10-R7 (a): whole months only. DAYS is refused, and the setting says what it is", () => {
    expect(LEASE_MINIMUM_DESCRIPTION).toBe("The shortest lease, in whole months; rent is billed monthly.");
    expect(validateLeaseMinimum({ length: "6", unit: "MONTHS" })).toEqual({ months: 6 });
    expect(validateLeaseMinimum({ length: 6 })).toEqual({ months: 6 });
    expect(() => validateLeaseMinimum({ length: 7, unit: "DAYS" })).toThrow(LeaseMinimumError);
    expect(() => validateLeaseMinimum({ length: 7, unit: "DAYS" })).toThrow("whole months; rent is billed monthly, and daily letting is not available");
    expect(() => validateLeaseMinimum({ length: 1, unit: "WEEKS" })).toThrow(LeaseMinimumError);
    expect(() => validateLeaseMinimum({ length: 0, unit: "MONTHS" })).toThrow("between 1 and 120");
    expect(() => validateLeaseMinimum({ length: 121, unit: "MONTHS" })).toThrow("between 1 and 120");
    expect(() => validateLeaseMinimum({ length: 1.5 })).toThrow("whole number of months");
  });

  it("the earliest end: whole months on, the day before (inclusive end), with the 31st clamped", () => {
    expect(earliestEndFor(day("2026-03-01"), months(1)).toISOString().slice(0, 10)).toBe("2026-03-31");
    expect(earliestEndFor(day("2026-03-15"), months(1)).toISOString().slice(0, 10)).toBe("2026-04-14");
    expect(earliestEndFor(day("2026-01-31"), months(1)).toISOString().slice(0, 10)).toBe("2026-02-27");
    expect(earliestEndFor(day("2026-03-01"), months(12)).toISOString().slice(0, 10)).toBe("2027-02-28");
  });

  it("refuses a term shorter than the minimum, on the dates only; an open-ended lease has nothing to check", () => {
    const month = DEFAULT_LEASE_MINIMUM;
    expect(() => assertLeaseMeetsMinimum({ startDate: day("2026-03-01"), endDate: null }, month)).not.toThrow();
    expect(() => assertLeaseMeetsMinimum({ startDate: day("2026-03-01"), endDate: day("2026-03-31") }, month)).not.toThrow();
    expect(() => assertLeaseMeetsMinimum({ startDate: day("2026-03-01"), endDate: day("2026-03-30") }, month)).toThrow(LeaseMinimumError);
    expect(() => assertLeaseMeetsMinimum({ startDate: day("2026-03-01"), endDate: day("2026-03-30") }, month)).toThrow(
      "The lease is shorter than the company's minimum of 1 month: a lease from 2026-03-01 must end on or after 2026-03-31",
    );
    // a one-week letting is no longer possible by any setting
    expect(() => assertLeaseMeetsMinimum({ startDate: day("2026-03-01"), endDate: day("2026-03-07") }, month)).toThrow("minimum of 1 month");
    // the golden master's leases: twelve months, 2025-03-01 to 2026-02-28
    expect(() => assertLeaseMeetsMinimum({ startDate: day("2025-03-01"), endDate: day("2026-02-28") }, month)).not.toThrow();
    expect(() => assertLeaseMeetsMinimum({ startDate: day("2025-03-01"), endDate: day("2026-02-28") }, months(12))).not.toThrow();
    expect(() => assertLeaseMeetsMinimum({ startDate: day("2025-03-01"), endDate: day("2026-02-27") }, months(12))).toThrow("minimum of 12 months");
    // the time of day never matters
    expect(() => assertLeaseMeetsMinimum({ startDate: new Date("2026-03-01T21:00:00Z"), endDate: new Date("2026-03-31T02:00:00Z") }, month)).not.toThrow();
  });
});
