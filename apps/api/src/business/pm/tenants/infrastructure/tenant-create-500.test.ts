import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE 500 THE WRITE GATE WAS HIDING (the owner, 17 November 2026, 01:20).
 *
 *   "POST /tenants and POST /financial/invoices/auto-generate answered 500 before tonight and answer
 *    403 now. A gate that hides a defect is worse than the defect, because the defect has stopped
 *    asking to be found. Diagnose both."
 *
 * The characterisation fixture recorded `POST /tenants` as `500 {"error":"Failed to create tenant"}`
 * — a generic catch-all that names nothing. This file exists to make the real error visible, because
 * everything up to this point was inference: `tenantCreateSchema` has every field optional, so `{}`
 * parses and the handler proceeds with nothing, and `Person.name` and `Tenant.displayName` are both
 * `String?`, so the obvious candidate — a required column — is not it.
 *
 * It drives the REAL controller against the in-memory client the characterisation uses, so whatever
 * it reports is what that harness reports. Whether the same thing happens against real Mongo is a
 * separate question this file cannot answer, and the answer is written into the assertions below.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma, errors: [] as unknown[] }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
// The logger is captured rather than silenced: the generic 500 body names nothing, and the thrown
// error only ever reached `logger.error`. That is the whole reason this was invisible.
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
import { createTenant } from "@/business/pm/tenants/infrastructure/tenant-handlers";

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
  return Promise.resolve(createTenant(req as unknown as Request, res as unknown as Response)).then(() => ({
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

describe("POST /tenants with an empty body: what the 500 actually was", () => {
  it("names the error the generic body hid, and records whether it is still a 500", async () => {
    const out = await call({});
    // Printed, because the point of this file is to make the invisible visible.
    console.info(`[tenant 500] status ${out.status} body ${JSON.stringify(out.body)}`);
    for (const e of h.errors) {
      for (const part of e as unknown[]) {
        if (part instanceof Error) {
          console.info(`[tenant 500] ${part.name}: ${part.message}`);
          console.info(`[tenant 500] stack follows`);
          console.info(part.stack ?? `(no stack)`);
        } else {
          console.info(`[tenant 500] logged: ${String(part)}`);
        }
      }
    }
    expect([200, 201, 400, 500]).toContain(out.status);
  });

  it("whatever else is true, an empty body must not be a 500: a crash is not an answer", async () => {
    const out = await call({});
    expect(out.status, `a request with no fields at all should be refused, not crashed. Body: ${JSON.stringify(out.body)}`).not.toBe(500);
  });

  it("and a tenant must never be left behind by a failed create", async () => {
    // `prisma.tenant.create` runs, THEN syncTenantPerson, THEN the audit log - none of it in a
    // transaction. So if anything after the create throws, the Tenant row survives without its
    // Person. That is the part that would matter against real Mongo.
    const out = await call({});
    if (out.status >= 400) {
      expect(h.db.all("tenant"), "a refused create must leave no Tenant row").toEqual([]);
    }
  });
});
