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

import { listInvoices } from "./financial/InvoiceController";
import { getOwnerLedger } from "./owner/OwnerFinanceController";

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
  it("PINS: GET /financial/invoices sorts by invoiceDate alone (invoices generated together tie)", async () => {
    const r = await call(listInvoices as never, { query: { month: "3", year: "2025" } });
    expect(r.status).toBe(200);
    expect(calls.invoiceFindMany).toHaveLength(1);
    expect((calls.invoiceFindMany[0] as { orderBy: unknown }).orderBy).toEqual({ invoiceDate: "desc" });
  });

  it("PINS: GET /owners/:ownerId/ledger lists Ownerships by startDate alone (same-day Ownerships tie)", async () => {
    const r = await call(getOwnerLedger as never, { params: { ownerId: "o1" }, query: { includeOwnerships: "true" } });
    expect(r.status).toBe(200);
    expect(calls.ownershipFindMany).toHaveLength(1);
    expect((calls.ownershipFindMany[0] as { orderBy: unknown }).orderBy).toEqual({ startDate: "desc" });
  });
});
