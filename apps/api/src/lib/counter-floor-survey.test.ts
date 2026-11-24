import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Brief 6 item 1 (round 4 Q4-3): the counter-floor survey's rules, without a database.
 * The parity block proves the survey derives the SAME floor as the code that creates
 * the counter (account-ledger.service.ts), on FakePrisma.
 */
const holder = vi.hoisted(() => ({ db: null as unknown as { asGlobalClient: Record<string | symbol, unknown>; seed: (m: string, d: object) => void } }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => holder.db.asGlobalClient[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { generateInvoiceNumber, generateReceiptNumber } from "@/services/financial/account-ledger.service";
import {
  buildFloorRows,
  floorLimit,
  invoiceFloorPart,
  judgeFloors,
  parseFloorExplanations,
  receiptFloorPart,
  type NumberedDoc,
} from "./counter-floor-survey";

const C = "0000000000000000000000c1";
const D = "0000000000000000000000d2";
const receipts = (companyId: string, year: string, n: number, from = 1): NumberedDoc[] =>
  Array.from({ length: n }, (_, i) => ({ companyId, number: `RCP-${year}-${String(from + i).padStart(5, "0")}` }));

describe("counter-floor survey: the bound (floor > 2 x count + 10)", () => {
  it("the limit is 2 x count + 10", () => {
    expect(floorLimit(0)).toBe(10);
    expect(floorLimit(600)).toBe(1210);
  });

  it("a sane Company passes: 600 receipts numbered 1..600 under count+1", () => {
    const rows = buildFloorRows({ payments: receipts(C, "2025", 600), invoices: [] });
    expect(rows).toEqual([expect.objectContaining({ companyId: C, kind: "RECEIPT", period: "2025", floor: 600, periodCount: 600, boundCount: 600 })]);
    expect(judgeFloors(rows, []).ok).toBe(true);
  });

  it("a typo floor blocks: RCP-2025-40000 against 600 receipts", () => {
    const rows = buildFloorRows({ payments: [...receipts(C, "2025", 599), { companyId: C, number: "RCP-2025-40000" }], invoices: [] });
    const out = judgeFloors(rows, []);
    expect(out.ok).toBe(false);
    expect(out.unexplained).toEqual([expect.objectContaining({ floor: 40000, boundCount: 600, limit: 1210, verdict: "FLAGGED" })]);
  });

  it("the receipt bound counts ALL of the Company's payments (count+1 had no year filter), so year two is not flagged", () => {
    // 900 receipts in 2025, then 2026 continues the company-wide count: RCP-2026-00901..01000.
    const rows = buildFloorRows({ payments: [...receipts(C, "2025", 900), ...receipts(C, "2026", 100, 901)], invoices: [] });
    const y2026 = rows.find((r) => r.period === "2026")!;
    expect(y2026).toMatchObject({ floor: 1000, periodCount: 100, boundCount: 1000 });
    expect(judgeFloors(rows, []).ok).toBe(true);
  });

  it("typed and other-format receipts count towards the bound but never set the floor", () => {
    const rows = buildFloorRows({
      payments: [...receipts(C, "2025", 3), { companyId: C, number: "MANUAL-0001" }, { companyId: C, number: "RCP-2025-12A" }],
      invoices: [],
    });
    expect(rows[0]).toMatchObject({ floor: 3, periodCount: 4, boundCount: 5 });
  });

  it("each Company is judged on its own count", () => {
    const rows = buildFloorRows({ payments: [...receipts(C, "2025", 50), { companyId: D, number: "RCP-2025-00050" }], invoices: [] });
    const out = judgeFloors(rows, []);
    expect(out.unexplained.map((r) => r.companyId)).toEqual([D]); // 50 > 2 x 1 + 10
  });

  it("M3: only INV-YY-NNNNNN sets an invoice floor; old 4-digit numbers count but never set it", () => {
    expect(invoiceFloorPart("INV-26-000041")).toEqual({ period: "26", seq: 41 });
    expect(invoiceFloorPart("INV-26-0041")).toBeNull();
    expect(receiptFloorPart("RCP-2025-00090")).toEqual({ period: "2025", seq: 90 });
    const old = Array.from({ length: 300 }, (_, i) => ({ companyId: C, number: `INV-25-${String(i).padStart(4, "0")}` }));
    const sane = buildFloorRows({ payments: [], invoices: old });
    expect(sane[0]).toMatchObject({ kind: "INVOICE", period: "25", floor: 0, periodCount: 300, boundCount: 300 });
    const typo = buildFloorRows({ payments: [], invoices: [...old, { companyId: C, number: "INV-25-123456" }] });
    expect(judgeFloors(typo, []).unexplained).toEqual([expect.objectContaining({ kind: "INVOICE", floor: 123456, boundCount: 301 })]);
  });

  it("shows an existing counter's lastNumber", () => {
    const rows = buildFloorRows({ payments: receipts(C, "2025", 2), invoices: [], counters: [{ companyId: C, kind: "RECEIPT", period: "2025", lastNumber: 7 }] });
    expect(rows[0].counterLastNumber).toBe(7);
  });
});

describe("counter-floor survey: explanations", () => {
  const typoRows = () => buildFloorRows({ payments: [...receipts(C, "2025", 599), { companyId: C, number: "RCP-2025-40000" }], invoices: [] });
  const entry = { companyId: C, kind: "RECEIPT", period: "2025", floor: 40000, reason: "Typed in 2025 by the branch; customers hold it, numbers continue above it", reviewedBy: "operator A" };

  it("an explained flagged floor passes, and the explanation is shown", () => {
    const out = judgeFloors(typoRows(), parseFloorExplanations(JSON.stringify({ explanations: [entry] })));
    expect(out.ok).toBe(true);
    expect(out.rows[0]).toMatchObject({ verdict: "EXPLAINED", explanation: { reviewedBy: "operator A" } });
  });

  it("an explanation for a different floor value does not explain it (the floor moved), and is reported as unused", () => {
    const out = judgeFloors(typoRows(), parseFloorExplanations(JSON.stringify([{ ...entry, floor: 39999 }])));
    expect(out.ok).toBe(false);
    expect(out.unused).toHaveLength(1);
  });

  it("refuses a malformed file: no reason, no reviewer, a bad id, a numeric period", () => {
    expect(() => parseFloorExplanations("{")).toThrow(/not valid JSON/);
    expect(() => parseFloorExplanations(JSON.stringify({}))).toThrow(/expected/);
    expect(() => parseFloorExplanations(JSON.stringify([{ ...entry, reason: "" }]))).toThrow(/reason/);
    expect(() => parseFloorExplanations(JSON.stringify([{ ...entry, reviewedBy: " " }]))).toThrow(/reviewedBy/);
    expect(() => parseFloorExplanations(JSON.stringify([{ ...entry, companyId: "acme" }]))).toThrow(/companyId/);
    expect(() => parseFloorExplanations(JSON.stringify([{ ...entry, period: 2025 }]))).toThrow(/period/);
    expect(() => parseFloorExplanations(JSON.stringify([{ ...entry, kind: "INVOICE", period: "2025" }]))).toThrow(/2-digit/);
  });
});

describe("counter-floor survey: parity with the code that creates the counter", () => {
  beforeEach(() => {
    holder.db = new FakePrisma() as unknown as typeof holder.db;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2025-06-15T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("the receipt floor the survey prints is the one generateReceiptNumber starts from", async () => {
    const numbers = ["RCP-2025-00017", "RCP-2025-00003", "MANUAL-0001", "RCP-2025-40000", "RCP-2024-99999", "RCP-2025-7x"];
    for (const n of numbers) holder.db.seed("financialPayment", { companyId: C, receiptNumber: n, isDeleted: n === "RCP-2025-40000" });
    const row = buildFloorRows({ payments: numbers.map((number) => ({ companyId: C, number })), invoices: [] }).find((r) => r.period === "2025")!;
    expect(row.floor).toBe(40000);
    expect(await generateReceiptNumber(C)).toBe(`RCP-2025-${String(row.floor + 1).padStart(5, "0")}`);
  });

  it("the invoice floor the survey prints is the one generateInvoiceNumber starts from", async () => {
    const numbers = ["INV-25-0073", "INV-25-000041", "INV-25-9999", "INV-24-000500"];
    for (const n of numbers) holder.db.seed("invoice", { companyId: C, invoiceNumber: n });
    const row = buildFloorRows({ payments: [], invoices: numbers.map((number) => ({ companyId: C, number })) }).find((r) => r.period === "25")!;
    expect(row.floor).toBe(41);
    expect(await generateInvoiceNumber(C)).toBe("INV-25-000042");
  });
});
