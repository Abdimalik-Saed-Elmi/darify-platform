import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * PINNING TESTS for known bug 5, "unstable row order where queries have no explicit sort"
 * (docs/known-bugs-phase0.md, ADR-016). They assert today's query shape ON PURPOSE and are
 * scheduled for Phase 1. When a tiebreaker is added, delete or invert the matching test, update
 * docs/known-bugs-phase0.md, and drop the matching sort from the golden-master mask register.
 *
 * MongoDB returns rows that tie on the sort key in no guaranteed order, so these two responses
 * can list the same rows in a different order from one call to the next. The golden master
 * re-sorts them (mask register R3 and R4). An in-memory fake sorts stably, so the tests pin the
 * cause (the orderBy the handler sends) rather than trying to reproduce a reshuffle.
 *
 * TICKET 72 (3 December 2026) HAS INVERTED THE FIRST OF THE TWO, as this header's own instruction
 * says to do when a tiebreaker is added: `listInvoices` now sends a TOTAL order and the test below
 * pins that order instead of the single key. The change of pin is the fix landing, not a pin
 * quietly edited to make a red test green - the bug it pinned is measured gone
 * (docs/docs/findings/M2-invoice-tiebreak-1203/), and the handler's own comment carries the
 * measurement that chose the keys. `getOwnerLedger` is NOT ticket 72's and its pin stands
 * unchanged: KNOWN BUG 5 is half fixed, and the half that is not still reads as a known bug.
 */

const calls = vi.hoisted(() => ({ invoiceFindMany: [] as unknown[], ownershipFindMany: [] as unknown[] }));
vi.mock("@/lib/prisma", () => {
  const empty = async () => [];
  const db: Record<string, Record<string, unknown>> = {
    invoice: {
      findMany: async (args: unknown) => {
        calls.invoiceFindMany.push(args);
        return [];
      },
      count: async () => 0,
    },
    user: { findFirst: async () => ({ id: "o1", name: "Owner", email: "o@x.test", phone: null }) },
    // Brief 15 A: the month filter reads the Company's zone.
    company: { findFirst: async () => ({ timezone: "Africa/Mogadishu" }) },
    ownerLedgerTransaction: { findMany: empty, count: async () => 0, findFirst: async () => null },
    ownership: {
      findMany: async (args: unknown) => {
        calls.ownershipFindMany.push(args);
        return [];
      },
    },
  };
  return { default: db };
});
vi.mock("@/services/ownership-occupancy.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/ownership-occupancy.service")>()),
  reconcileOwnershipOccupancy: vi.fn(async () => undefined),
}));

import { InvoicesController } from "@/business/pm/invoices/presentation/invoices.controller";
import { ServiceInvoiceRegister } from "@/business/pm/invoices/infrastructure/service.invoice-register";
import { getOwnerLedger } from "./owner/OwnerFinanceController";

const listInvoices = (req: Request, res: Response) => new InvoicesController(new ServiceInvoiceRegister()).listInvoices(req, res);

function call(handler: (req: Request, res: Response) => unknown, input: { params?: object; query?: object }) {
  let status = 200;
  let body: unknown;
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: unknown) {
      body = b;
      return res;
    },
  };
  const req = { params: input.params ?? {}, query: input.query ?? {}, body: {}, user: { id: "a1", companyId: "c1", role: "ADMIN" } };
  return Promise.resolve(handler(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body }));
}

beforeEach(() => {
  calls.invoiceFindMany = [];
  calls.ownershipFindMany = [];
});

describe("KNOWN BUG 5 (pinned until Phase 1): list queries sorted on a non-unique key only", () => {
  /*
   * TICKET 72 FIXED THIS ONE, so the pin moves to the order that fixes it. `invoiceDate` is a DAY
   * and the read is paged, so the single key was not a total order and the two engines cut
   * different sets at a page boundary inside a tie group. The keys were chosen by measurement
   * (docs/docs/findings/M2-invoice-tiebreak-1203): `createdAt` and `invoiceNumber` order BOTH
   * engines identically, while `{ id: "desc" }` does not - the engines' id values are unrelated.
   * If a later change drops a key from this array, this test is the thing that notices.
   */
  it("PINS TICKET 72'S FIX: GET /financial/invoices sorts by invoiceDate, then createdAt, then the per-company-unique invoiceNumber - a TOTAL order", async () => {
    const r = await call(listInvoices as never, { query: { month: "3", year: "2025" } });
    expect(r.status).toBe(200);
    expect(calls.invoiceFindMany).toHaveLength(1);
    expect((calls.invoiceFindMany[0] as { orderBy: unknown }).orderBy).toEqual([
      { invoiceDate: "desc" },
      { createdAt: "desc" },
      { invoiceNumber: "desc" },
    ]);
  });

  it("PINS: GET /owners/:ownerId/ledger lists Ownerships by startDate alone (same-day Ownerships tie)", async () => {
    const r = await call(getOwnerLedger as never, { params: { ownerId: "o1" }, query: { includeOwnerships: "true" } });
    expect(r.status).toBe(200);
    expect(calls.ownershipFindMany).toHaveLength(1);
    expect((calls.ownershipFindMany[0] as { orderBy: unknown }).orderBy).toEqual({ startDate: "desc" });
  });
});
