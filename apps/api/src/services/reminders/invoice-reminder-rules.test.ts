import { describe, expect, it } from "vitest";
import {
  dueReminderOffset,
  invoiceDueReminderKey,
  invoiceOverdueReminderKey,
  isInvoiceOpen,
  isReminderHour,
  localDateKey,
  localHour,
  overdueReminderDay,
  shouldMarkOverdue,
} from "./invoice-reminder-rules";

const d = (iso: string) => new Date(iso);

describe("localDateKey / localHour", () => {
  it("uses the company timezone, not UTC", () => {
    // 22:30 UTC on Sep 30 is already Oct 1 in Mogadishu (UTC+3).
    expect(localDateKey(d("2026-09-30T22:30:00Z"), "Africa/Mogadishu")).toBe(
      "2026-10-01",
    );
    expect(localDateKey(d("2026-09-30T22:30:00Z"), "UTC")).toBe("2026-09-30");
    expect(localHour(d("2026-09-30T22:30:00Z"), "Africa/Mogadishu")).toBe(1);
  });

  it("falls back to UTC for an unknown timezone", () => {
    expect(localDateKey(d("2026-09-30T22:30:00Z"), "Not/AZone")).toBe(
      "2026-09-30",
    );
  });
});

describe("isInvoiceOpen", () => {
  it("is open when unpaid status and balance remains", () => {
    expect(isInvoiceOpen({ status: "PENDING", balance: 100 })).toBe(true);
    expect(isInvoiceOpen({ status: "PARTIALLY_PAID", balance: 40 })).toBe(true);
    expect(isInvoiceOpen({ status: "OVERDUE", balance: 100 })).toBe(true);
  });

  it("is closed when paid, cancelled or nothing left to pay", () => {
    expect(isInvoiceOpen({ status: "PAID", balance: 0 })).toBe(false);
    expect(isInvoiceOpen({ status: "CANCELLED", balance: 100 })).toBe(false);
    expect(isInvoiceOpen({ status: "PENDING", balance: 0 })).toBe(false);
  });
});

describe("dueReminderOffset", () => {
  const reminderDays = [7, 3, 1];

  it("returns the matching days-before when today is a reminder day", () => {
    expect(
      dueReminderOffset({
        dueDate: d("2026-10-01T00:00:00Z"),
        todayKey: "2026-09-24",
        reminderDays,
      }),
    ).toBe(7);
    expect(
      dueReminderOffset({
        dueDate: d("2026-10-01T00:00:00Z"),
        todayKey: "2026-09-30",
        reminderDays,
      }),
    ).toBe(1);
  });

  it("returns null on non-reminder days and after the due date", () => {
    expect(
      dueReminderOffset({
        dueDate: d("2026-10-01T00:00:00Z"),
        todayKey: "2026-09-26",
        reminderDays,
      }),
    ).toBeNull();
    expect(
      dueReminderOffset({
        dueDate: d("2026-10-01T00:00:00Z"),
        todayKey: "2026-10-02",
        reminderDays: [...reminderDays, -1],
      }),
    ).toBeNull();
  });

  it("supports a same-day reminder when 0 is configured", () => {
    expect(
      dueReminderOffset({
        dueDate: d("2026-10-01T00:00:00Z"),
        todayKey: "2026-10-01",
        reminderDays: [0],
      }),
    ).toBe(0);
  });
});

describe("overdueReminderDay", () => {
  const dueDate = d("2026-10-01T00:00:00Z");

  it("fires the day after the due date, then weekly", () => {
    expect(overdueReminderDay({ dueDate, todayKey: "2026-10-02" })).toBe(1);
    expect(overdueReminderDay({ dueDate, todayKey: "2026-10-09" })).toBe(8);
    expect(overdueReminderDay({ dueDate, todayKey: "2026-10-16" })).toBe(15);
  });

  it("stays quiet on other days", () => {
    expect(overdueReminderDay({ dueDate, todayKey: "2026-10-01" })).toBeNull();
    expect(overdueReminderDay({ dueDate, todayKey: "2026-10-03" })).toBeNull();
    expect(overdueReminderDay({ dueDate, todayKey: "2026-09-20" })).toBeNull();
  });
});

describe("shouldMarkOverdue", () => {
  const dueDate = d("2026-10-01T00:00:00Z");

  it("marks an unpaid PENDING invoice past its due date", () => {
    expect(
      shouldMarkOverdue({ status: "PENDING", balance: 100, dueDate }, "2026-10-02"),
    ).toBe(true);
  });

  it("does not mark on the due date itself", () => {
    expect(
      shouldMarkOverdue({ status: "PENDING", balance: 100, dueDate }, "2026-10-01"),
    ).toBe(false);
  });

  it("keeps PARTIALLY_PAID (overdue is shown as a badge for part-paid invoices)", () => {
    expect(
      shouldMarkOverdue(
        { status: "PARTIALLY_PAID", balance: 50, dueDate },
        "2026-10-05",
      ),
    ).toBe(false);
  });

  it("never marks paid or cancelled invoices", () => {
    expect(
      shouldMarkOverdue({ status: "PAID", balance: 0, dueDate }, "2026-10-05"),
    ).toBe(false);
    expect(
      shouldMarkOverdue({ status: "CANCELLED", balance: 100, dueDate }, "2026-10-05"),
    ).toBe(false);
  });
});

describe("isReminderHour", () => {
  it("only sends during local daytime", () => {
    expect(isReminderHour(7)).toBe(false);
    expect(isReminderHour(8)).toBe(true);
    expect(isReminderHour(20)).toBe(true);
    expect(isReminderHour(21)).toBe(false);
  });
});

describe("dedupe keys", () => {
  it("are stable per invoice and occasion", () => {
    expect(invoiceDueReminderKey("inv1", 3)).toBe("invoice_due:inv1:d3");
    expect(invoiceOverdueReminderKey("inv1", "2026-10-02")).toBe(
      "invoice_overdue:inv1:day:2026-10-02",
    );
  });
});
