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

describe("KNOWN BUG M3 (pinned until Phase 1 / Tier 2): generateInvoiceNumber draws a random 4-digit number", () => {
  it("PINS M3: the number is INV-<2-digit server year>-<4 random digits from randomInt(0, 10000)>, not a sequence", async () => {
    draws.next = [7, 4521];
    expect(await generateInvoiceNumber(C)).toBe("INV-26-0007");
    expect(await generateInvoiceNumber(C)).toBe("INV-26-4521"); // the next invoice is not 0008
    expect(draws.calls).toEqual([
      [0, 10000],
      [0, 10000],
    ]);
  });

  it("PINS M3: a number already used is redrawn, checked with a separate read (no transaction, no lock)", async () => {
    holder.db.seed("invoice", { companyId: C, invoiceNumber: "INV-26-0007" });
    draws.next = [7, 7, 8];
    expect(await generateInvoiceNumber(C)).toBe("INV-26-0008");
    // Nothing is reserved: asking again before the invoice is saved can hand out the same number.
    draws.next = [8];
    expect(await generateInvoiceNumber(C)).toBe("INV-26-0008");
  });

  it("PINS M3: after 20 colliding draws it gives up with an error (the request fails)", async () => {
    holder.db.seed("invoice", { companyId: C, invoiceNumber: "INV-26-0042" });
    draws.next = Array.from({ length: 20 }, () => 42);
    await expect(generateInvoiceNumber(C)).rejects.toThrow("Unable to generate a unique invoice number");
    expect(draws.calls).toHaveLength(20);
  });
});

describe("KNOWN BUG M2 (pinned until Phase 1 / Tier 2): generateReceiptNumber is count + 1", () => {
  it("PINS M2: the receipt number is the count of ALL the company's payments (cancelled ones too) + 1", async () => {
    holder.db.seed("financialPayment", { companyId: C, receiptNumber: "RCP-2026-00001", isDeleted: false });
    holder.db.seed("financialPayment", { companyId: C, receiptNumber: "RCP-2026-00002", isDeleted: true });
    holder.db.seed("financialPayment", { companyId: "other", receiptNumber: "RCP-2026-00001", isDeleted: false });
    expect(await generateReceiptNumber(C)).toBe("RCP-2026-00003");
  });

  it("PINS M2: two receipts drawn before either payment is saved get the same number", async () => {
    const a = await generateReceiptNumber(C);
    const b = await generateReceiptNumber(C);
    expect(a).toBe("RCP-2026-00001");
    expect(b).toBe(a);
  });

  it("PINS M2: a user-typed receipt number still counts, and the year never resets the sequence", async () => {
    holder.db.seed("financialPayment", { companyId: C, receiptNumber: "MANUAL-0001", isDeleted: false });
    vi.setSystemTime(new Date("2027-01-10T12:00:00Z"));
    expect(await generateReceiptNumber(C)).toBe("RCP-2027-00002");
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

  it("PINS: PAID and PARTIALLY_PAID do not depend on the clock, and the paid check is exact (no tolerance)", () => {
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    expect(computeInvoiceStatus(500, 500, due)).toBe("PAID");
    expect(computeInvoiceStatus(500, 499.999, due)).toBe("PARTIALLY_PAID");
  });
});
