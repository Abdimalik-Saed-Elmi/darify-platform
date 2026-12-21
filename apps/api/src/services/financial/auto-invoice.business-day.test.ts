import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Brief 14 G8 (round 10 R10-G8, "the money defect, confirmed in code"): the auto-invoice bills the
 * Company's local month at run time. Before this fix the service took the zone's midnight as an
 * instant and applied `startOfDay` again, so in a UTC process "today" was one day early at every
 * hour: at the default 02:00 local on 1 December it billed November, the job stamped December done,
 * and December's rent was never auto-invoiced.
 *
 * These are the boundary hours the brief names, for a Mogadishu Company (UTC+3, no DST):
 * 00:30, 02:00 and 02:59 local on the 1st; the 31st at 23:30 local; and December into January.
 * The period arithmetic (`billingPeriodContaining`, `invoiceDueDate`) is the real code; only the
 * database and the posting side-effects are stubbed.
 */

const db = vi.hoisted(() => ({
  timezone: "Africa/Mogadishu" as string | null,
  leases: [] as unknown[],
  leaseWhere: null as Record<string, unknown> | null,
  created: [] as Array<Record<string, unknown>>,
  settings: { billingPeriodStandard: "CALENDAR", invoiceDueDay: 5 } as Record<string, unknown>,
}));

vi.mock("@/lib/prisma", () => ({
  default: {
    company: { findFirst: async () => ({ timezone: db.timezone }) },
    lease: {
      findMany: async (args: { where: Record<string, unknown> }) => {
        db.leaseWhere = args.where;
        return db.leases;
      },
    },
    invoice: {
      create: async (args: { data: Record<string, unknown> }) => {
        db.created.push(args.data);
        return { id: `inv-${db.created.length}`, invoiceNumber: args.data.invoiceNumber };
      },
    },
    // No rent schedules: the run's write of the period's schedule finds none.
    rentSchedule: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
    async $transaction(work: (tx: unknown) => Promise<unknown>) {
      return work(this);
    },
  },
}));
vi.mock("@/services/financial/rent-postings.service", () => ({ syncInvoiceBooksNow: vi.fn(async () => undefined) }));
vi.mock("@/services/utility/utility-charge.service", () => ({ attachPendingUtilityCharges: vi.fn(async () => undefined) }));
vi.mock("@/utils/company-settings", () => ({ getOrCreateCompanySettings: async () => db.settings }));
vi.mock("@/services/financial/account-ledger.service", () => ({
  generateInvoiceNumber: async () => "INV-TEST",
  computeInvoiceStatus: () => "PENDING",
}));
vi.mock("@/services/financial/invoice.service", () => ({ findExistingInvoiceForPeriod: async () => null, INVOICE_RUN_ATTEMPTS: 10, isRentPeriodTaken: () => false }));

import { autoGenerateInvoicesForCompany } from "./auto-invoice.service";

const utc = (iso: string) => new Date(iso);
/** A date label: UTC midnight of the calendar date (R10-G3(a)), the form the lease filter compares against. */
const dateLabel = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
/**
 * What PM's period arithmetic writes for the first day of a month: midnight in the process's own
 * zone (round 10 "frame (c)", via date-fns `startOfDay`). In production the process runs at UTC, so
 * this equals the date label; on a developer machine at UTC+3 it is 21:00Z the day before. Comparing
 * against it keeps the assertion true in both, which is the point: the MONTH is the Company's.
 */
const pmMonthStart = (y: number, m: number) => new Date(y, m - 1, 1);

function lease(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: "lease-1",
    unitId: "unit-1",
    startDate: dateLabel(2025, 1, 1),
    endDate: null,
    status: "ACTIVE",
    billingPeriodMonths: null,
    paymentFrequency: "MONTHLY",
    rentAmount: 500,
    unit: { building: { id: "bld-1" } },
    tenants: [{ tenant: { id: "tenant-1" } }],
    ...over,
  };
}

async function runAt(iso: string) {
  vi.setSystemTime(utc(iso));
  db.created.length = 0;
  db.leaseWhere = null;
  const out = await autoGenerateInvoicesForCompany("company-1");
  return { out, invoice: db.created[0], where: db.leaseWhere };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  db.timezone = "Africa/Mogadishu";
  db.leases = [lease()];
  db.settings = { billingPeriodStandard: "CALENDAR", invoiceDueDay: 5 };
});
afterEach(() => {
  vi.useRealTimers();
});

describe("G8: the month billed is the Company's local month at run time (Mogadishu, UTC+3)", () => {
  it("00:30 local on 1 December (21:30Z on 30 November) bills December", async () => {
    const { invoice } = await runAt("2025-11-30T21:30:00Z");
    expect(invoice.periodStartDate).toEqual(pmMonthStart(2025, 12));
  });

  it("02:00 local on 1 December, the default schedule (23:00Z on 30 November), bills December, not November, due on 5 December", async () => {
    const { out, invoice } = await runAt("2025-11-30T23:00:00Z");
    expect(out.createdCount).toBe(1);
    expect(invoice.periodStartDate).toEqual(pmMonthStart(2025, 12));
    expect(invoice.periodEndDate).toEqual(new Date(2025, 11, 31));
    expect(invoice.dueDate).toEqual(new Date(2025, 11, 5));
  });

  it("with Invoice Due Day 1 the invoice is due on 1 December itself", async () => {
    db.settings = { billingPeriodStandard: "CALENDAR", invoiceDueDay: 1 };
    const { invoice } = await runAt("2025-11-30T23:00:00Z");
    expect(invoice.dueDate).toEqual(new Date(2025, 11, 1));
  });

  it("a 30-day month: 02:00 local on 1 November bills 1 to 30 November, due 5 November", async () => {
    const { invoice } = await runAt("2025-10-31T23:00:00Z");
    expect(invoice.periodStartDate).toEqual(pmMonthStart(2025, 11));
    expect(invoice.periodEndDate).toEqual(new Date(2025, 10, 30));
    expect(invoice.dueDate).toEqual(new Date(2025, 10, 5));
  });

  it("a leap year: 00:00 local on 29 February 2028 is still February (1 to 29), and 02:00 local on 1 March is March", async () => {
    const feb = await runAt("2028-02-28T21:00:00Z"); // 00:00 Mogadishu, 29 February 2028
    expect(feb.invoice.periodStartDate).toEqual(pmMonthStart(2028, 2));
    expect(feb.invoice.periodEndDate).toEqual(new Date(2028, 1, 29));
    expect(feb.invoice.dueDate).toEqual(new Date(2028, 1, 5));
    const mar = await runAt("2028-02-29T23:00:00Z"); // 02:00 Mogadishu, 1 March 2028
    expect(mar.invoice.periodStartDate).toEqual(pmMonthStart(2028, 3));
    expect(mar.invoice.periodEndDate).toEqual(new Date(2028, 2, 31));
  });

  it("LEASE_MONTHS with a mid-month anchor: a lease from the 18th is billed 18 November to 17 December on 1 December, and 18 December to 17 January from the 18th", async () => {
    db.settings = { billingPeriodStandard: "LEASE_MONTHS", invoiceDueDay: 5 };
    db.leases = [lease({ startDate: dateLabel(2025, 1, 18) })];
    const dec1 = await runAt("2025-11-30T23:00:00Z"); // 02:00 Mogadishu, 1 December
    expect(dec1.invoice.periodStartDate).toEqual(new Date(2025, 10, 18));
    expect(dec1.invoice.periodEndDate).toEqual(new Date(2025, 11, 17));
    expect(dec1.invoice.dueDate).toEqual(new Date(2025, 10, 5)); // PM's existing rule: the due day of the period's first month
    const dec18 = await runAt("2025-12-17T23:00:00Z"); // 02:00 Mogadishu, 18 December
    expect(dec18.invoice.periodStartDate).toEqual(new Date(2025, 11, 18));
    expect(dec18.invoice.periodEndDate).toEqual(new Date(2026, 0, 17));
    const dec17 = await runAt("2025-12-16T23:00:00Z"); // 02:00 Mogadishu, 17 December: still the November-anchored period
    expect(dec17.invoice.periodStartDate).toEqual(new Date(2025, 10, 18));
  });

  it("02:59 local on 1 December (23:59Z on 30 November) bills December", async () => {
    const { invoice } = await runAt("2025-11-30T23:59:00Z");
    expect(invoice.periodStartDate).toEqual(pmMonthStart(2025, 12));
  });

  it("23:30 local on 31 December (20:30Z) still bills December, not January", async () => {
    const { invoice } = await runAt("2025-12-31T20:30:00Z");
    expect(invoice.periodStartDate).toEqual(pmMonthStart(2025, 12));
  });

  it("02:00 local on 1 January 2026 (23:00Z on 31 December 2025) bills January 2026: the year follows the Company's day", async () => {
    const { invoice } = await runAt("2025-12-31T23:00:00Z");
    expect(invoice.periodStartDate).toEqual(pmMonthStart(2026, 1));
    // The due day is the Company's Invoice Due Day of the billed month (January), not December's.
    expect(invoice.dueDate).toEqual(new Date(2026, 0, 5));
    expect(invoice.periodEndDate).toEqual(new Date(2026, 0, 31));
  });

  it("LEASE_MONTHS (the default standard) picks the anniversary period that contains the Company's day", async () => {
    db.settings = { billingPeriodStandard: "LEASE_MONTHS", invoiceDueDay: 5 };
    const { invoice } = await runAt("2025-11-30T23:00:00Z");
    expect(invoice.periodStartDate).toEqual(pmMonthStart(2025, 12));
  });
});

describe("G8: the day is the Company's, not the process's or UTC's", () => {
  it("a UTC Company at 23:00Z on 30 November is still in November", async () => {
    db.timezone = "UTC";
    const { invoice } = await runAt("2025-11-30T23:00:00Z");
    expect(invoice.periodStartDate).toEqual(pmMonthStart(2025, 11));
  });

  it("the lease filter uses the Company's business date as a date label: a lease starting on the 1st is in, one that ended on the 30th is out", async () => {
    const { where } = await runAt("2025-11-30T21:30:00Z"); // 00:30 local, 1 December
    const w = where as { startDate: { lte: Date }; OR: Array<{ endDate?: { gte: Date } | null }> };
    expect(w.startDate.lte).toEqual(dateLabel(2025, 12, 1));
    expect(w.OR[1].endDate?.gte).toEqual(dateLabel(2025, 12, 1));
    // Before the fix both bounds were 30 November 00:00Z: a lease that ended on the 30th was still
    // billed, and one that started on the 1st was not.
    expect(w.startDate.lte).not.toEqual(dateLabel(2025, 11, 30));
  });

  it("a Company whose timezone is not an IANA name is billed in Africa/Mogadishu (R10-G2 default) rather than throwing", async () => {
    db.timezone = "Mogadishu Time";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { out, invoice } = await runAt("2025-11-30T23:00:00Z");
    expect(out.createdCount).toBe(1);
    expect(invoice.periodStartDate).toEqual(pmMonthStart(2025, 12));
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
