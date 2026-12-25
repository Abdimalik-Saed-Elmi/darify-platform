import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * #159 (ruled, non-money, on PR #58's "determinism wins"): GET /admin/owners/:ownerId ordered the
 * owner's Ownerships by startDate only, so Ownerships that start on the same day came back in the
 * database's own order - insertion order on MongoDB, no defined order on PostgreSQL - and the golden
 * master's two arms disagreed. The order is now total: startDate desc, then id asc.
 *
 * Written to FAIL before the fix (the ties come back in insertion order, which is not id order here)
 * and PASS after. FakePrisma with the schema, through the real handler. Every name is invented.
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));
vi.mock("@/services/owner-ledger.service", () => ({ ownerBalanceForScope: async () => 0 }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { getOwnerById } from "./OwnerController";

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const ADMIN = hex(0xad);
const OWNER = hex(0x0a1);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);

async function get() {
  let status = 200;
  let body: unknown;
  const res = {
    status(c: number) { status = c; return res; },
    json(b: unknown) { body = b; return res; },
  };
  const req = {
    params: { ownerId: OWNER }, query: {}, body: {}, headers: {}, get: () => undefined,
    user: { id: ADMIN, email: "ahmed@example.test", companyId: C, role: "ADMIN", name: "Ahmed" },
  };
  await getOwnerById(req as unknown as Request, res as unknown as Response);
  return { status, body: body as { data: { ownerships: Array<{ id: string; startDate: Date }> } } };
}

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Invented Homes", currency: "USD", country: "SO" });
  h.db.seed("user", { id: ADMIN, companyId: C, role: "ADMIN", name: "Ahmed", email: "ahmed@example.test", password: "x", isDeleted: false });
  h.db.seed("user", { id: OWNER, companyId: C, role: "PROPERTY_OWNER", name: "Cabdi Invented", email: "cabdi@example.test", password: "x", isActive: true, isDeleted: false });
  h.db.seed("building", { id: hex(0xb1), companyId: C, name: "Invented Plaza", isDeleted: false });
  for (const n of [0x43, 0x41, 0x42, 0x40]) h.db.seed("unit", { id: hex(n), companyId: C, buildingId: hex(0xb1), unitNumber: `U${n}`, status: "OCCUPIED", isDeleted: false });
  // Inserted out of id order; three share a startDate, one starts later.
  const own = (id: number, unit: number, start: string) =>
    h.db.seed("ownership", { id: hex(id), companyId: C, unitId: hex(unit), ownerId: OWNER, startDate: D(start), isActive: true, isDeleted: false });
  own(0x5c, 0x43, "2024-01-01");
  own(0x5a, 0x41, "2024-01-01");
  own(0x5d, 0x40, "2025-06-01");
  own(0x5b, 0x42, "2024-01-01");
});

describe("#159: an owner's Ownerships come back in a total order", () => {
  it("startDate desc, and Ownerships that start on the same day by id", async () => {
    const out = await get();
    expect(out.status).toBe(200);
    expect(out.body.data.ownerships.map((o) => o.id)).toEqual([hex(0x5d), hex(0x5a), hex(0x5b), hex(0x5c)]);
  });
});
