import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE SECOND 500 THE WRITE GATE WAS HIDING (the owner, 17 November 2026, 01:20).
 *
 *   "If the fix only makes the request answer properly, take it tonight — that is not a money change,
 *    it is a crash. If fixing either one changes what money gets created, stop and it joins the money
 *    lane. `auto-generate` is the one I would expect to."
 *
 * The characterisation fixture recorded `POST /financial/invoices/auto-generate` as
 * `500 {"error":"Failed to auto-generate invoices"}` — another generic catch-all naming nothing. The
 * first one turned out to be the harness (FakePrisma had no `$runCommandRaw`), so this file asks the
 * same question of this route rather than assuming the same answer.
 *
 * It calls the controller directly, so the write gate is not in the way, and it captures the logger
 * because the generic body is where the real error went to die.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma, errors: [] as unknown[] }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({
  default: {
    error: (...args: unknown[]) => h.errors.push(args),
    warn: () => undefined,
    info: () => undefined,
    debug: () => undefined,
    success: () => undefined,
  },
}));
vi.mock("@/lib/audit-log-writer", () => ({ createAuditLog: async () => undefined }));

import type { Request, Response } from "express";
import { FakePrisma } from "@/test-support/fake-prisma";
import { autoGenerateInvoices } from "@/business/pm/invoices/infrastructure/invoice-write-handlers";

const C = "665f0000000000000000c001";
const STAFF = { id: "665f0000000000000000a001", role: "ADMIN", companyId: C, name: "Ayan", email: "a@x.test" };

function call(body: object) {
  let status = 200;
  let payload: unknown;
  const res = {
    status(c: number) { status = c; return res; },
    json(b: unknown) { payload = b; return res; },
  };
  const req = { params: {}, query: {}, body, user: STAFF, ip: "127.0.0.1", get: () => undefined };
  return Promise.resolve(autoGenerateInvoices(req as unknown as Request, res as unknown as Response)).then(() => ({
    status,
    body: payload as Record<string, unknown>,
  }));
}

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.errors = [];
  h.db.seed("company", { id: C, name: "Hamar Homes", currency: "USD", isActive: true, isDeleted: false });
  h.db.seed("user", { ...STAFF, isDeleted: false, isActive: true });
});

describe("POST /financial/invoices/auto-generate on an empty company: what the 500 actually was", () => {
  it("names the error the generic body hid", async () => {
    const out = await call({});
    console.info(`[auto-gen 500] status ${out.status} body ${JSON.stringify(out.body).slice(0, 300)}`);
    for (const e of h.errors) {
      for (const part of e as unknown[]) {
        if (part instanceof Error) {
          console.info(`[auto-gen 500] ${part.name}: ${part.message}`);
          console.info(part.stack ?? `(no stack)`);
        } else {
          console.info(`[auto-gen 500] logged: ${String(part)}`);
        }
      }
    }
    expect([200, 201, 400, 500]).toContain(out.status);
  });

  it("a company with nothing to invoice is not an error: it has generated nothing", async () => {
    // The honest answer for a company with no rent schedules and no charges is zero invoices, not a
    // crash. This is the assertion that says whether the fix is a crash fix or a money change.
    const out = await call({});
    expect(out.status, `an empty company should answer, not crash. Body: ${JSON.stringify(out.body)}`).not.toBe(500);
  });

  it("and nothing was invoiced on the way: no Invoice, no payment, no journal entry", async () => {
    await call({});
    expect(h.db.all("invoice"), "an empty company must create no Invoice").toEqual([]);
    expect(h.db.all("financialPayment"), "and no payment").toEqual([]);
    expect(h.db.all("journalEntry"), "and nothing posted to the books").toEqual([]);
  });
});
