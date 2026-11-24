import { describe, expect, it } from "vitest";
import {
  canCancelOwnerInvoice,
  cancelledPeriodKey,
  checkPaymentAmount,
  computeOwnerInvoiceStatus,
  defaultDueDate,
  highestSequenceNumber,
  isOwnerInvoicePastDue,
  lineRateSource,
  maxFromOwnerBalance,
  monthPeriod,
  nextSequenceNumber,
  ownersOnDay,
  ownershipHeldOn,
  recomputeTotals,
  summarizeLines,
  unitCountLabel,
  unitsByOwnerOnDay,
  validateLines,
} from "./owner-invoice-rules";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("monthPeriod", () => {
  it("covers the whole calendar month in UTC", () => {
    const p = monthPeriod("2026-02");
    expect(p.key).toBe("2026-02");
    expect(p.start.toISOString()).toBe("2026-02-01T00:00:00.000Z");
    expect(p.end.toISOString()).toBe("2026-02-28T00:00:00.000Z");
    expect(defaultDueDate(p).toISOString()).toBe("2026-02-10T00:00:00.000Z");
  });

  it("rejects malformed months", () => {
    expect(() => monthPeriod("2026-13")).toThrow();
    expect(() => monthPeriod("26-01")).toThrow();
  });

  it("frees a cancelled period for a re-issue", () => {
    expect(cancelledPeriodKey("2026-10", "abc")).toBe("2026-10:cancelled:abc");
  });
});

describe("ownership on the period's first day", () => {
  const first = d("2026-10-01");
  const base = { ownerId: "o1", unitId: "u1", isActive: true, endDate: null };

  it("counts an Ownership that started on or before the first day", () => {
    expect(ownershipHeldOn({ ...base, startDate: d("2026-10-01") }, first)).toBe(true);
    expect(ownershipHeldOn({ ...base, startDate: d("2025-01-15") }, first)).toBe(true);
  });

  it("skips an Ownership that starts after the first day", () => {
    expect(ownershipHeldOn({ ...base, startDate: d("2026-10-02") }, first)).toBe(false);
  });

  it("gives the first day to the next Owner when one ends on it", () => {
    const old = { ...base, startDate: d("2024-01-01"), endDate: d("2026-10-01"), isActive: false };
    const next = { ...base, ownerId: "o2", startDate: d("2026-10-01") };
    expect(ownershipHeldOn(old, first)).toBe(false);
    expect(ownersOnDay([old, next], first).get("u1")?.ownerId).toBe("o2");
  });

  it("bills an Ownership that ended later in the month to its old Owner", () => {
    const old = { ...base, startDate: d("2024-01-01"), endDate: d("2026-10-15"), isActive: false };
    const next = { ...base, ownerId: "o2", startDate: d("2026-10-15") };
    expect(ownersOnDay([old, next], first).get("u1")?.ownerId).toBe("o1");
  });

  it("never counts an inactive Ownership without an end date or a deleted one", () => {
    expect(ownershipHeldOn({ ...base, startDate: d("2024-01-01"), isActive: false }, first)).toBe(false);
    expect(ownershipHeldOn({ ...base, startDate: d("2024-01-01"), isDeleted: true }, first)).toBe(false);
  });

  it("bills a Unit once even when two Ownerships overlap", () => {
    const a = { ...base, startDate: d("2024-01-01") };
    const b = { ...base, ownerId: "o2", startDate: d("2025-01-01") };
    const map = unitsByOwnerOnDay([a, b], first);
    expect(map.get("o2")).toEqual(["u1"]);
    expect(map.has("o1")).toBe(false);
  });
});

describe("summarizeLines", () => {
  it("groups 30 × 2+1 at $20 and 15 × 3+1 at $40 into two rows, 45 units, $1,200", () => {
    const lines = [
      ...Array.from({ length: 30 }, () => ({ unitTypeName: "2+1", rate: 20, amount: 20 })),
      ...Array.from({ length: 15 }, () => ({ unitTypeName: "3+1", rate: 40, amount: 40 })),
    ];
    const s = summarizeLines(lines);
    expect(s.rows).toHaveLength(2);
    expect(s.rows[0]).toMatchObject({ unitTypeName: "2+1", rate: 20, units: 30, amount: 600 });
    expect(s.rows[1]).toMatchObject({ unitTypeName: "3+1", rate: 40, units: 15, amount: 600 });
    expect(s.totalUnits).toBe(45);
    expect(s.totalAmount).toBe(1200);
    expect(unitCountLabel(s.totalUnits)).toBe("45 units");
  });

  it("splits one Unit Type billed at two rates", () => {
    const s = summarizeLines([
      { unitTypeName: "2+1", rate: 20, amount: 20 },
      { unitTypeName: "2+1", rate: 25, amount: 25 },
      { unitTypeName: "2+1", rate: 20, amount: 20 },
    ]);
    expect(s.rows.map((r) => [r.rate, r.units])).toEqual([[20, 2], [25, 1]]);
  });

  it("labels lines without a Unit Type", () => {
    expect(summarizeLines([{ unitTypeName: "", rate: 10, amount: 10 }]).rows[0].unitTypeName).toBe(
      "No unit type",
    );
    expect(unitCountLabel(1)).toBe("1 unit");
  });
});

describe("validateLines / lineRateSource", () => {
  it("requires a rate on every line and a positive total", () => {
    expect(validateLines([])).toMatch(/at least one/);
    expect(validateLines([{ unitId: "u1", rate: null }])).toMatch(/rate/);
    expect(validateLines([{ unitId: "u1", rate: 0 }])).toMatch(/greater than zero/);
    expect(validateLines([{ unitId: "u1", rate: 5 }, { unitId: "u1", rate: 5 }])).toMatch(/more than one/);
    expect(validateLines([{ unitId: "u1", rate: 5 }, { unitId: "u2", rate: 0 }])).toBeNull();
  });

  it("marks an edited rate MANUAL", () => {
    expect(lineRateSource({ amount: 20, source: "UNIT_TYPE" }, 20)).toBe("UNIT_TYPE");
    expect(lineRateSource({ amount: 20, source: "UNIT_TYPE" }, 25)).toBe("MANUAL");
    expect(lineRateSource({ amount: null, source: "NONE" }, 25)).toBe("MANUAL");
  });
});

describe("computeOwnerInvoiceStatus", () => {
  const now = d("2026-10-20");
  const due = d("2026-10-10");

  it("is OVERDUE when past due and unpaid", () => {
    expect(computeOwnerInvoiceStatus({ totalAmount: 100, paidAmount: 0, dueDate: due, now })).toBe("OVERDUE");
  });

  it("is PENDING on the due day itself", () => {
    expect(
      computeOwnerInvoiceStatus({ totalAmount: 100, paidAmount: 0, dueDate: due, now: d("2026-10-10") }),
    ).toBe("PENDING");
  });

  it("stays PARTIALLY_PAID past due (overdue is a badge) and PAID when settled", () => {
    expect(computeOwnerInvoiceStatus({ totalAmount: 100, paidAmount: 40, dueDate: due, now })).toBe(
      "PARTIALLY_PAID",
    );
    expect(isOwnerInvoicePastDue({ status: "PARTIALLY_PAID", balance: 60, dueDate: due }, now)).toBe(true);
    expect(computeOwnerInvoiceStatus({ totalAmount: 100, paidAmount: 100, dueDate: due, now })).toBe("PAID");
    expect(
      computeOwnerInvoiceStatus({ totalAmount: 100, paidAmount: 0, dueDate: due, now, cancelled: true }),
    ).toBe("CANCELLED");
  });

  it("recomputes totals from active payments", () => {
    expect(recomputeTotals({ totalAmount: 1375, activePaymentAmounts: [900] })).toEqual({
      paidAmount: 900,
      balance: 475,
    });
  });
});

describe("payments from owner balance", () => {
  it("caps a $1,375 invoice at the $900 balance; the rest stays outstanding", () => {
    expect(maxFromOwnerBalance({ invoiceBalance: 1375, ownerBalance: 900 })).toBe(900);
    expect(
      checkPaymentAmount({ amount: 900, invoiceBalance: 1375, source: "OWNER_BALANCE", ownerBalance: 900 }),
    ).toEqual({ ok: true });
    const tooMuch = checkPaymentAmount({
      amount: 901,
      invoiceBalance: 1375,
      source: "OWNER_BALANCE",
      ownerBalance: 900,
    });
    expect(tooMuch.ok).toBe(false);
    expect(recomputeTotals({ totalAmount: 1375, activePaymentAmounts: [900] }).balance).toBe(475);
  });

  it("never takes more than is owed, and nothing from a negative balance", () => {
    expect(maxFromOwnerBalance({ invoiceBalance: 100, ownerBalance: 500 })).toBe(100);
    expect(maxFromOwnerBalance({ invoiceBalance: 100, ownerBalance: -20 })).toBe(0);
  });

  it("does not cap cash/bank payments by the owner balance", () => {
    expect(
      checkPaymentAmount({ amount: 1375, invoiceBalance: 1375, source: "ACCOUNT", ownerBalance: 0 }),
    ).toEqual({ ok: true });
    expect(checkPaymentAmount({ amount: 1400, invoiceBalance: 1375, source: "ACCOUNT" }).ok).toBe(false);
    expect(checkPaymentAmount({ amount: 0, invoiceBalance: 1375, source: "ACCOUNT" }).ok).toBe(false);
  });
});

describe("canCancelOwnerInvoice", () => {
  it("refuses while active payments exist", () => {
    expect(canCancelOwnerInvoice({ status: "PARTIALLY_PAID", activePaymentCount: 1 }).ok).toBe(false);
    expect(canCancelOwnerInvoice({ status: "PENDING", activePaymentCount: 0 }).ok).toBe(true);
    expect(canCancelOwnerInvoice({ status: "CANCELLED", activePaymentCount: 0 }).ok).toBe(false);
  });
});

describe("numbering", () => {
  it("continues the per-year sequence", () => {
    expect(nextSequenceNumber("OSC", 2026, null)).toBe("OSC-2026-0001");
    expect(nextSequenceNumber("OSC", 2026, "OSC-2026-0041")).toBe("OSC-2026-0042");
    expect(nextSequenceNumber("OSC", 2027, "OSC-2026-0041")).toBe("OSC-2027-0001");
  });

  it("finds the highest number past 9999", () => {
    expect(
      highestSequenceNumber("OSC", 2026, ["OSC-2026-9999", "OSC-2026-10000", "OSC-2025-50000"]),
    ).toBe("OSC-2026-10000");
  });
});
