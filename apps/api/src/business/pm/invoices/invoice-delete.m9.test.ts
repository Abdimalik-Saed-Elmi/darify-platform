import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * M9 (Tier 2, ADR-034; backend-money #12): an Invoice is never hard-deleted.
 * DELETE /api/v1/admin/financial/invoices/:invoiceId refuses with 409 and a
 * code, and points at cancellation, which remains. No row is removed, whether
 * or not the Invoice is in the books. The service-layer delete is gone, so no
 * job, import or script can reach it either.
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { InvoicesController } from "./presentation/invoices.controller";
import { ServiceInvoiceRegister } from "./infrastructure/service.invoice-register";

const deleteInvoice = (req: Request, res: Response) => new InvoicesController(new ServiceInvoiceRegister()).deleteInvoice(req, res);
import * as invoiceService from "@/services/financial/invoice.service";

const C = "c1";

function call(handler: (req: Request, res: Response) => unknown, params: object) {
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
  const req = {
    params,
    query: {},
    body: {},
    user: { id: "a1", companyId: C, role: "ADMIN" },
    socket: { remoteAddress: "127.0.0.1" },
    headers: {},
    get: () => undefined,
  };
  return Promise.resolve(handler(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body }));
}

beforeEach(() => {
  h.db = new FakePrisma();
  // An Invoice the books never saw (no Journal Entry): the one case the old path removed.
  h.db.seed("invoice", {
    id: "inv1", companyId: C, invoiceNumber: "INV-25-000035", tenantId: "t1", unitId: "u1", buildingId: "b1", leaseId: "l1",
    totalAmount: 550, rentAmount: 550, paidAmount: 0, balance: 550, status: "PENDING", isDeleted: false,
    periodStartDate: new Date("2025-04-01T00:00:00Z"), periodEndDate: new Date("2025-04-30T00:00:00Z"), dueDate: new Date("2025-04-05T00:00:00Z"),
  });
});

describe("M9: invoices are never hard-deleted", () => {
  it("DELETE refuses with 409 INVOICE_DELETE_NOT_ALLOWED and leaves the invoice in place", async () => {
    const out = await call(deleteInvoice as never, { invoiceId: "inv1" });
    expect(out.status).toBe(409);
    expect(out.body).toMatchObject({ success: false, code: "INVOICE_DELETE_NOT_ALLOWED" });
    expect((out.body as { error: string }).error).toMatch(/Cancel/);
    expect(h.db.all("invoice").map((i) => i.id)).toEqual(["inv1"]);
    expect(h.db.all("invoice")[0]).toMatchObject({ isDeleted: false, status: "PENDING" });
  });

  it("an unknown invoice is still 404", async () => {
    const out = await call(deleteInvoice as never, { invoiceId: "nope" });
    expect(out.status).toBe(404);
  });

  it("the service layer has no hard delete any more", () => {
    expect((invoiceService as Record<string, unknown>).hardDeleteInvoice).toBeUndefined();
  });
});
