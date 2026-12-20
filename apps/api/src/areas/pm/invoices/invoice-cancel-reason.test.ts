import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * A CANCELLED INVOICE SAYS WHY (the owner, 16 November 2026, 01:00, built on his 01:50 word).
 *
 *   "A cancelled invoice is money the company said it was owed and then said it was not. Twelve
 *    months later, somebody will ask why. 'No reason' is not an answer anybody can defend to a
 *    client."
 *
 * He found it by writing the guide: cancelling a PAYMENT has always demanded a reason; cancelling
 * an INVOICE, next door, did not. The reason was already carried into the books — it goes to
 * `reverseJournalEntry` and is stored on the reversing entry — it was simply optional, so every
 * cancellation ever made carries the fallback words "Invoice cancelled".
 *
 * Two cases, which are the two he asked for:
 *   1. no reason -> refused, and NOTHING is written (the invoice is untouched, the books untouched);
 *   2. a reason  -> it is the words that reach the books, not the fallback.
 *
 * Forward-only, in his words: "do not touch a single cancellation already made." There is no
 * migration here and no past reversal is rewritten.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

// The books are not what this file is proving: it watches what the cancel HANDS them.
const booked = vi.hoisted(() => ({ calls: [] as Array<{ invoiceId: string; reason?: string | null }> }));
vi.mock("@/services/financial/rent-postings.service", () => ({
  syncInvoiceBooks: vi.fn(async (_tx: unknown, input: { invoiceId: string; reason?: string | null }) => {
    booked.calls.push({ invoiceId: input.invoiceId, reason: input.reason ?? null });
  }),
  assertInvoiceCancellable: vi.fn(async () => undefined),
}));
vi.mock("@/services/books/cash-and-bank-transaction", () => ({
  withCashAndBankTransaction: vi.fn(async (work: (tx: unknown) => Promise<unknown>) => work(h.db.asGlobalClient)),
  cashAndBankRuleMessage: () => null,
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { InvoicesController } from "./presentation/invoices.controller";
import { ServiceInvoiceRegister } from "./infrastructure/service.invoice-register";

const cancelInvoice = (req: Request, res: Response) => new InvoicesController(new ServiceInvoiceRegister()).cancelInvoice(req, res);

const C = "c1";

function call(handler: (req: Request, res: Response) => unknown, params: object, body: object = {}) {
  let status = 200;
  let payload: unknown;
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: unknown) {
      payload = b;
      return res;
    },
  };
  const req = {
    params,
    query: {},
    body,
    user: { id: "a1", companyId: C, role: "ADMIN" },
    socket: { remoteAddress: "127.0.0.1" },
    headers: {},
    get: () => undefined,
  };
  return Promise.resolve(handler(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body: payload }));
}

beforeEach(() => {
  booked.calls = [];
  h.db = new FakePrisma();
  h.db.seed("invoice", {
    id: "inv1", companyId: C, invoiceNumber: "INV-26-000063", tenantId: "t1", unitId: "u1", buildingId: "b1", leaseId: "l1",
    totalAmount: 558.9, rentAmount: 450, paidAmount: 0, balance: 558.9, status: "PENDING", isDeleted: false,
    periodStartDate: new Date("2026-10-01T00:00:00Z"), periodEndDate: new Date("2026-10-31T00:00:00Z"), dueDate: new Date("2026-10-05T00:00:00Z"),
  });
});

describe("cancelling an invoice says why", () => {
  it("refuses a cancellation with no reason, and writes nothing at all", async () => {
    const out = await call(cancelInvoice as never, { invoiceId: "inv1" });

    expect(out.status).toBe(400);
    expect(out.body).toMatchObject({ success: false, code: "REASON_REQUIRED" });
    expect(String((out.body as { error: string }).error)).toBe("Give a reason for cancelling this invoice");

    // Nothing moved: the invoice is as it was, and the books were never asked.
    expect(h.db.all("invoice")[0]).toMatchObject({ status: "PENDING", balance: 558.9 });
    expect(booked.calls).toEqual([]);
  });

  it("refuses a reason that is only spaces", async () => {
    const out = await call(cancelInvoice as never, { invoiceId: "inv1" }, { reason: "   " });
    expect(out.status).toBe(400);
    expect(h.db.all("invoice")[0]).toMatchObject({ status: "PENDING" });
    expect(booked.calls).toEqual([]);
  });

  it("cancels with a reason, and those words are what reach the books", async () => {
    const out = await call(cancelInvoice as never, { invoiceId: "inv1" }, { reason: "  Billed to the wrong tenant  " });

    expect(out.status).toBe(200);
    expect(h.db.all("invoice")[0]).toMatchObject({ status: "CANCELLED", balance: 0 });
    // Trimmed, and NOT the old fallback.
    expect(booked.calls).toEqual([{ invoiceId: "inv1", reason: "Billed to the wrong tenant" }]);
    expect(booked.calls[0]!.reason).not.toBe("Invoice cancelled");
  });

  it("takes the reason from the query string too, as the payment path does", async () => {
    let status = 200;
    const res = { status(c: number) { status = c; return res; }, json() { return res; } };
    const req = {
      params: { invoiceId: "inv1" },
      query: { reason: "Duplicate of INV-26-000061" },
      body: {},
      user: { id: "a1", companyId: C, role: "ADMIN" },
      socket: { remoteAddress: "127.0.0.1" },
      headers: {},
      get: () => undefined,
    };
    await (cancelInvoice as never as (q: Request, s: Response) => Promise<unknown>)(req as never, res as never);
    expect(status).toBe(200);
    expect(booked.calls).toEqual([{ invoiceId: "inv1", reason: "Duplicate of INV-26-000061" }]);
  });

  it("an unknown invoice is still 404, and is not asked for a reason first", async () => {
    const out = await call(cancelInvoice as never, { invoiceId: "nope" }, {});
    expect(out.status).toBe(404);
  });
});
