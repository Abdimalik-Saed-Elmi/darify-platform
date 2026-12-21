import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * PINNING TESTS for known bugs (docs/known-bugs-phase0.md, ADR-016). These assert today's
 * behaviour ON PURPOSE, bugs included, so the Phase 0 golden master and these tests agree on what
 * "unchanged" means. Each bug is scheduled for Phase 1 (or Tier 2, ADR-034). When one is fixed,
 * delete or invert its test here and update docs/known-bugs-phase0.md in the same change.
 * Do NOT treat these as a specification.
 */

const holder = vi.hoisted(() => ({ db: null as unknown as { asGlobalClient: Record<string | symbol, unknown> } }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => holder.db.asGlobalClient[prop] }),
}));
const draws = vi.hoisted(() => ({ next: [] as number[], calls: [] as Array<[number, number]> }));
vi.mock("crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("crypto")>();
  const randomInt = (min: number, max: number) => {
    draws.calls.push([min, max]);
    if (!draws.next.length) throw new Error("test ran out of scripted random draws");
    return draws.next.shift()!;
  };
  return { ...actual, default: { ...actual, randomInt }, randomInt };
});

import { FakePrisma } from "@/test-support/fake-prisma";
import { computeInvoiceStatus, generateInvoiceNumber, generateReceiptNumber } from "./account-ledger.service";

const C = "c1";

beforeEach(() => {
  holder.db = new FakePrisma();
  draws.next = [];
  draws.calls = [];
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-15T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

// M3 was pinned here until Tier 2 fixed it (spike/tier2-m3-invoice-numbers). The pinning tests were
// inverted in the same change: they now state the fixed behaviour.
describe("M3 FIXED (Tier 2): invoice numbers come from a per-Company counter, INV-<YY>-<6 digits>", () => {
  it("numbers are sequential from the counter, in the wider format, and draw no random number", async () => {
    expect(await generateInvoiceNumber(C)).toBe("INV-26-000001");
    expect(await generateInvoiceNumber(C)).toBe("INV-26-000002");
    expect(draws.calls).toEqual([]);
    expect(holder.db.all("documentNumberCounter")).toEqual([expect.objectContaining({ companyId: C, kind: "INVOICE", period: "26", lastNumber: 2 })]);
  });

  it("a number is reserved when it is handed out: two asked for before either invoice is saved differ", async () => {
    const a = await generateInvoiceNumber(C);
    const b = await generateInvoiceNumber(C);
    expect(a).not.toBe(b);
  });

  it("the counter starts above the highest number already issued in the new format; old random numbers are left alone", async () => {
    holder.db.seed("invoice", { companyId: C, invoiceNumber: "INV-26-0007" }); // historical random 4-digit: never renumbered
    holder.db.seed("invoice", { companyId: C, invoiceNumber: "INV-26-000041" });
    holder.db.seed("invoice", { companyId: "other", invoiceNumber: "INV-26-000900" });
    expect(await generateInvoiceNumber(C)).toBe("INV-26-000042");
    expect(holder.db.all("invoice").map((i) => i.invoiceNumber)).toEqual(["INV-26-0007", "INV-26-000041", "INV-26-000900"]);
  });

  it("a number already held is skipped, never an error (no 500 on a collision)", async () => {
    holder.db.seed("documentNumberCounter", { companyId: C, kind: "INVOICE", period: "26", lastNumber: 4 });
    holder.db.seed("invoice", { companyId: C, invoiceNumber: "INV-26-000005" });
    holder.db.seed("invoice", { companyId: C, invoiceNumber: "INV-26-000006" });
    expect(await generateInvoiceNumber(C)).toBe("INV-26-000007");
  });

  it("each Company and each year has its own sequence", async () => {
    expect(await generateInvoiceNumber("other")).toBe("INV-26-000001");
    expect(await generateInvoiceNumber(C)).toBe("INV-26-000001");
    vi.setSystemTime(new Date("2027-01-02T12:00:00Z"));
    expect(await generateInvoiceNumber(C)).toBe("INV-27-000001");
  });
});

// M2 was pinned here until Tier 2 fixed it (spike/tier2-m2-receipt-numbers); inverted in that change.
describe("M2 FIXED (Tier 2): receipt numbers come from a per-Company, per-year counter", () => {
  it("the counter starts above the highest sequence already issued with this year prefix (cancelled ones count too)", async () => {
    holder.db.seed("financialPayment", { companyId: C, receiptNumber: "RCP-2026-00001", isDeleted: false });
    holder.db.seed("financialPayment", { companyId: C, receiptNumber: "RCP-2026-00002", isDeleted: true });
    holder.db.seed("financialPayment", { companyId: "other", receiptNumber: "RCP-2026-00009", isDeleted: false });
    expect(await generateReceiptNumber(C)).toBe("RCP-2026-00003");
  });

  it("two receipts handed out before either payment is saved differ", async () => {
    const a = await generateReceiptNumber(C);
    const b = await generateReceiptNumber(C);
    expect(a).toBe("RCP-2026-00001");
    expect(b).toBe("RCP-2026-00002");
  });

  it("a user-typed number does not move the sequence; a typed number equal to the next one is skipped", async () => {
    holder.db.seed("financialPayment", { companyId: C, receiptNumber: "MANUAL-0001", isDeleted: false });
    holder.db.seed("financialPayment", { companyId: C, receiptNumber: "RCP-2026-00001", isDeleted: false });
    holder.db.seed("documentNumberCounter", { companyId: C, kind: "RECEIPT", period: "2026", lastNumber: 1 });
    holder.db.seed("financialPayment", { companyId: C, receiptNumber: "RCP-2026-00002", isDeleted: false }); // typed by a user
    expect(await generateReceiptNumber(C)).toBe("RCP-2026-00003");
  });

  it("a new year starts its own sequence above that year's history (historical numbers are never reused)", async () => {
    holder.db.seed("financialPayment", { companyId: C, receiptNumber: "RCP-2027-00113", isDeleted: false }); // count+1 era
    vi.setSystemTime(new Date("2027-01-10T12:00:00Z"));
    expect(await generateReceiptNumber(C)).toBe("RCP-2027-00114");
  });
});

describe("KNOWN BUG (pinned until Phase 1): computeInvoiceStatus reads the current clock", () => {
  const due = new Date("2026-09-05T00:00:00Z");

  it("PINS: the same unpaid invoice is PENDING before its due instant and OVERDUE after it, with no data change", () => {
    vi.setSystemTime(new Date("2026-09-04T23:59:59.999Z"));
    expect(computeInvoiceStatus(500, 0, due)).toBe("PENDING");
    vi.setSystemTime(new Date("2026-09-05T00:00:00.001Z"));
    expect(computeInvoiceStatus(500, 0, due)).toBe("OVERDUE");
  });

  it("PINS: it compares instants, not the company's business day (OVERDUE on the due day itself)", () => {
    // 09:00 on 5 September in Mogadishu, the due day, is already OVERDUE.
    vi.setSystemTime(new Date("2026-09-05T06:00:00Z"));
    expect(computeInvoiceStatus(500, 0, due)).toBe("OVERDUE");
  });

  it("PINS: PAID and PARTIALLY_PAID do not depend on the clock; FIXED: the paid check compares in cents", () => {
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    expect(computeInvoiceStatus(500, 500, due)).toBe("PAID");
    // In cents: 499.999 is 500.00, and a total stored as 500 + 291.67 (791.6700000000001) is paid by 791.67.
    expect(computeInvoiceStatus(500, 499.999, due)).toBe("PAID");
    expect(computeInvoiceStatus(500 + 291.67, 791.67, due)).toBe("PAID");
    expect(computeInvoiceStatus(500, 499.99, due)).toBe("PARTIALLY_PAID");
  });
});
