import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Ticket 70 review follow-up (ticket 95's PR): the `id` tie-break is the POSTGRESQL arm's only. The
 * MongoDB arm - the reference - must send exactly the orderBy it always sent, so its answers stay
 * byte-identical. This file runs the two paginated missing-relation sites on the MongoDB arm
 * (SUKAAN_DB unset, as the application reads it) and pins the orderBy each sorted read carries.
 */
const h = vi.hoisted(() => {
  delete process.env.SUKAAN_DB;
  return { db: null as unknown as import("@/test-support/fake-prisma").FakePrisma, orderBys: [] as Array<{ model: string; orderBy: unknown }> };
});
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined } }));
vi.mock("@/lib/prisma", () => {
  type Row = Record<string, unknown>;
  const record = (model: string, delegate: Row) =>
    new Proxy(delegate, {
      get(target, prop) {
        if (prop !== "findMany") return target[prop as string];
        return async (args: { orderBy?: unknown; skip?: number; take?: number; [k: string]: unknown }) => {
          const { orderBy, skip, take, ...rest } = args;
          h.orderBys.push({ model, orderBy });
          const rows = (await (target.findMany as (a: unknown) => Promise<Row[]>)(rest)) as Row[];
          return rows.slice(skip ?? 0, take === undefined ? undefined : (skip ?? 0) + take);
        };
      },
    });
  return {
    default: new Proxy(
      {},
      {
        get: (_t, prop) => {
          const client = h.db.asGlobalClient as unknown as Record<string | symbol, unknown>;
          if (prop === "unit" || prop === "ownership") return record(prop, client[prop] as Row);
          return client[prop];
        },
      },
    ),
  };
});

import { FakePrisma } from "@/test-support/fake-prisma";
import { usePostgres } from "@/lib/db-provider";
import { listUnitAssignments } from "@/controller/admin/owner/UnitAssignmentController";
import { listOwnerUnits } from "@/controller/admin/owner/OwnerProfileController";

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const OWNER = hex(0xa1);
const ADMIN = hex(0xad);

function world() {
  const fake = new FakePrisma({ schema: true });
  h.db = fake;
  fake.seed("company", { id: C, name: "Invented Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  fake.seed("user", { id: ADMIN, companyId: C, role: "ADMIN", name: "Ahmed", email: "ahmed@example.test", password: "x", isActive: true, isDeleted: false });
  fake.seed("user", { id: OWNER, companyId: C, role: "PROPERTY_OWNER", name: "Hodan Invented", email: "hodan@example.test", phone: null, password: "x", isActive: true, isDeleted: false });
  const unit = hex(0x101);
  fake.seed("unit", { id: unit, companyId: C, buildingId: null, unitNumber: "N1", floorNumber: 1, unitType: "Other", isDeleted: false });
  fake.seed("rentalProfile", { companyId: C, unitId: unit, status: "AVAILABLE", monthlyRent: 400 });
  fake.seed("ownership", { companyId: C, unitId: unit, ownerId: OWNER, startDate: new Date("2026-08-10T00:00:00.000Z"), endDate: null, isActive: true, isDeleted: false });
}

async function call(handler: unknown, params: Record<string, string> = {}) {
  let status = 200;
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json() {
      return res;
    },
  };
  const req = {
    params,
    query: { page: "1", limit: "5" },
    body: {},
    baseUrl: "",
    originalUrl: "",
    ip: "127.0.0.1",
    user: { id: ADMIN, email: "ahmed@example.test", companyId: C, role: "ADMIN", name: "Ahmed" },
    socket: { remoteAddress: "127.0.0.1" },
    headers: {},
    get: () => undefined,
  };
  h.orderBys = [];
  await (handler as (req: Request, res: Response) => unknown)(req as unknown as Request, res as unknown as Response);
  return { status, sorted: h.orderBys.filter((o) => JSON.stringify(o.orderBy ?? null).includes('"building"')) };
}

describe("ticket 70 review: the MongoDB arm's sorted reads are exactly as before (no tie-break)", () => {
  it("runs on the MongoDB arm", () => {
    expect(usePostgres).toBe(false);
  });
  it("unit-assignments: one sorted read, orderBy [building.name asc, unitNumber asc]", async () => {
    world();
    const r = await call(listUnitAssignments);
    expect(r.status).toBe(200);
    expect(r.sorted).toEqual([{ model: "unit", orderBy: [{ building: { name: "asc" } }, { unitNumber: "asc" }] }]);
  });
  it("owners/:ownerId/units: one sorted read, orderBy [unit.building.name asc, unit.unitNumber asc]", async () => {
    world();
    const r = await call(listOwnerUnits, { ownerId: OWNER });
    expect(r.status).toBe(200);
    expect(r.sorted).toEqual([{ model: "ownership", orderBy: [{ unit: { building: { name: "asc" } } }, { unit: { unitNumber: "asc" } }] }]);
  });
});
