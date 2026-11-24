import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Brief 14 G8 (round 10 R10-G8): the auto-invoice job's gates at the boundary hours, for a Mogadishu
 * Company on the default schedule (day 1 at 02:00 local). The job matches the Company's local day
 * and hour, and runs once per local month; with the service now billing the Company's local month
 * (auto-invoice.business-day.test.ts), the stamp and the month billed agree. Same shape as
 * src/controller/admin/automation/AutomationController.test.ts.
 */

const holder = vi.hoisted(() => ({ db: null as unknown as { asGlobalClient: Record<string | symbol, unknown> } }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => holder.db.asGlobalClient[prop] }),
}));

const generated = vi.hoisted(() => [] as string[]);
vi.mock("@/services/financial/auto-invoice.service", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/services/financial/auto-invoice.service")>();
  return {
    ...real,
    autoGenerateInvoicesForCompany: vi.fn(async (companyId: string) => {
      generated.push(companyId);
      return { createdCount: 1, invoiceNumbers: ["INV-TEST"] };
    }),
  };
});

import { FakePrisma } from "@/test-support/fake-prisma";
import { runAutoGenerateInvoicesJob } from "./auto-invoice.job";

const A = "company-mogadishu";
const utc = (iso: string) => new Date(iso);

function setup(lastRunAt: Date | null = null, timezone = "Africa/Mogadishu") {
  const db = new FakePrisma();
  holder.db = db as unknown as typeof holder.db;
  db.seed("company", { id: A, isDeleted: false, isActive: true, timezone });
  db.seed("companySettings", {
    companyId: A,
    automationEnabled: true,
    autoInvoiceEnabled: true,
    autoInvoiceDayOfMonth: 1,
    autoInvoiceHour: 2,
    autoInvoiceLastRunAt: lastRunAt,
  });
  return db;
}
const lastRunOf = (db: FakePrisma) => db.all("companySettings").find((s) => s.companyId === A)?.autoInvoiceLastRunAt ?? null;

async function tick(iso: string) {
  vi.setSystemTime(utc(iso));
  return runAutoGenerateInvoicesJob();
}

beforeEach(() => {
  generated.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("G8: the job fires on the Company's local day and hour", () => {
  it("00:30 local on 1 December (21:30Z on 30 November): not the hour yet, nothing runs", async () => {
    const db = setup();
    await tick("2025-11-30T21:30:00Z");
    expect(generated).toEqual([]);
    expect(lastRunOf(db)).toBeNull();
  });

  it("02:00 local on 1 December (23:00Z on 30 November): runs, and stamps the run", async () => {
    const db = setup();
    const summary = await tick("2025-11-30T23:00:00Z");
    expect(generated).toEqual([A]);
    expect(summary.companiesProcessed).toBe(1);
    expect(lastRunOf(db)).toEqual(utc("2025-11-30T23:00:00Z"));
  });

  it("02:59 local on 1 December (23:59Z on 30 November): still the scheduled hour, runs once", async () => {
    setup();
    await tick("2025-11-30T23:59:00Z");
    expect(generated).toEqual([A]);
  });

  it("a second tick in the same local month after the stamp is skipped", async () => {
    setup(utc("2025-11-30T23:00:00Z")); // stamped at 02:00 local, 1 December
    await tick("2025-11-30T23:59:00Z"); // 02:59 local, 1 December
    expect(generated).toEqual([]);
  });

  it("23:30 local on 31 December (20:30Z): not the day, nothing runs", async () => {
    setup();
    await tick("2025-12-31T20:30:00Z");
    expect(generated).toEqual([]);
  });
});

describe("G8: the job resolves the Company's zone as the service does (ledger review F3, F6 item 3)", () => {
  it("a Company whose timezone is not an IANA name is billed at 02:00 Mogadishu, and the fallback is in the run's errors", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const db = setup(null, "Mogadishu Time");
    const summary = await tick("2025-11-30T23:00:00Z"); // 02:00 local, 1 December, on Mogadishu's calendar
    expect(generated).toEqual([A]);
    expect(lastRunOf(db)).toEqual(utc("2025-11-30T23:00:00Z"));
    expect(summary.errors).toEqual([
      `company ${A}: timezone "Mogadishu Time" is not on the time zone list; billed on Africa/Mogadishu (R10-R8 guard). Contact support to correct it.`,
    ]);
    warn.mockRestore();
  });

  it("a Company with no timezone reads as Africa/Mogadishu (R10-G2 default) with no error line, not as UTC", async () => {
    setup(null, "");
    const summary = await tick("2025-11-30T23:00:00Z"); // 02:00 Mogadishu; in UTC it is still 30 November
    expect(generated).toEqual([A]);
    expect(summary.errors).toEqual([]);
  });
});

describe("G8: December into January, by the Company's month", () => {
  it("stamped in December (02:00 local on 1 December), it runs again at 02:00 local on 1 January 2026", async () => {
    const db = setup(utc("2025-11-30T23:00:00Z"));
    await tick("2025-12-31T23:00:00Z"); // 02:00 local, 1 January 2026
    expect(generated).toEqual([A]);
    expect(lastRunOf(db)).toEqual(utc("2025-12-31T23:00:00Z"));
  });

  it("a stamp at 23:30 local on 31 December and a tick at 02:00 local on 1 January are different months in Mogadishu, though the same UTC day", async () => {
    setup(utc("2025-12-31T20:30:00Z")); // 23:30 local, 31 December (a manual run)
    await tick("2025-12-31T23:00:00Z"); // 02:00 local, 1 January
    expect(generated).toEqual([A]);
  });

  it("for a UTC Company the same two instants are the same month, so January's tick waits for 02:00Z on 1 January", async () => {
    setup(utc("2025-12-31T20:30:00Z"), "UTC");
    await tick("2025-12-31T23:00:00Z"); // 23:00Z on 31 December: wrong day and hour in UTC
    expect(generated).toEqual([]);
    await tick("2026-01-01T02:00:00Z");
    expect(generated).toEqual([A]);
  });
});
