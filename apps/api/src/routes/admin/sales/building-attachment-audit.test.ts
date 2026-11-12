import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Brief 16 review fix F3, driven through the real wiring of Sales.Routes (as unit-two-roles.test.ts):
 *   - the PATCH of a Building's sales details keeps the before-image: its audit row carries `oldData`
 *     (the open row as it was) beside `newData`, so a changed cost or asking price has a history;
 *   - `currency` is never taken from a request body. It is the Company's currency (ADR-010), read the
 *     way a Listing's is, on the tick and nowhere else: the tick ignores a `currency` sent to it and the
 *     PATCH refuses one.
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { salesController } from "./Sales.Routes";
import { buildingAttachmentUpdateSchema, buildingAttachSchema } from "@/areas/sales/sales.validation";

const C = "c0000000000000000000000a";

function call(handler: (req: Request, res: Response) => unknown, params: object, body: object = {}) {
  let status = 200;
  let out: { success: boolean; data?: Record<string, unknown>; code?: string; error?: unknown } = { success: false };
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: typeof out) {
      out = b;
      return res;
    },
  };
  const req = { params, query: {}, body, user: { id: "a1", companyId: C, role: "ADMIN" }, socket: { remoteAddress: "127.0.0.1" }, headers: {}, get: () => undefined };
  return Promise.resolve(handler(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body: out }));
}

let buildingId: string;
const tickBody = { effectiveFrom: "2026-01-01", sellMode: "UNIT_BY_UNIT", capacity: "PRINCIPAL", costMinor: 500_000_00, description: "Ten flats" };
const audits = () => h.db.all("auditLog").filter((a) => a.entityType === "SALES_BUILDING_ATTACHMENT");
const row = () => h.db.all("salesBuildingAttachment")[0];

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Hamar Homes", currency: "USD", timezone: "Africa/Mogadishu" });
  buildingId = h.db.seed("building", { companyId: C, name: "Hodan Tower", isDeleted: false }).id as string;
  for (const unitNumber of ["101", "102"]) h.db.seed("unit", { companyId: C, buildingId, unitNumber, floorNumber: 1, isDeleted: false });
});

describe("the sales building PATCH keeps the before-image (Brief 16 review F3)", () => {
  it("a changed cost and asking price are audited with what they were", async () => {
    expect((await call(salesController.attachBuilding, { buildingId }, tickBody)).status).toBe(201);
    const patched = await call(salesController.updateBuildingAttachment, { buildingId }, { costMinor: 600_000_00, askingPriceMinor: 900_000_00 });
    expect(patched.status).toBe(200);
    // The answer is the row, as before.
    expect(patched.body.data).toMatchObject({ id: row().id, costMinor: 600_000_00, askingPriceMinor: 900_000_00, description: "Ten flats" });

    const [created, updated] = audits();
    expect(audits().map((a) => a.action)).toEqual(["CREATE", "UPDATE"]);
    expect(created.oldData ?? null).toBeNull();
    expect(updated.entityId).toBe(row().id);
    expect(updated.newData).toEqual({ costMinor: 600_000_00, askingPriceMinor: 900_000_00 });
    expect(updated.oldData).toMatchObject({ id: row().id, costMinor: 500_000_00, askingPriceMinor: null, currency: "USD", description: "Ten flats", sellMode: "UNIT_BY_UNIT", capacity: "PRINCIPAL" });
  });

  it("a second change is audited against the first: the history reads in order", async () => {
    await call(salesController.attachBuilding, { buildingId }, tickBody);
    await call(salesController.updateBuildingAttachment, { buildingId }, { costMinor: 600_000_00 });
    await call(salesController.updateBuildingAttachment, { buildingId }, { costMinor: 650_000_00, description: "Nine flats left" });
    expect(audits().slice(1).map((a) => [(a.oldData as { costMinor: number }).costMinor, (a.newData as { costMinor: number }).costMinor])).toEqual([
      [500_000_00, 600_000_00],
      [600_000_00, 650_000_00],
    ]);
    expect((audits()[2].oldData as { description: string }).description).toBe("Ten flats");
  });
});

describe("currency is the Company's, never the request's (Brief 16 review F3, ADR-010)", () => {
  it("the tick takes the Company's currency and ignores one sent in the body", async () => {
    const res = await call(salesController.attachBuilding, { buildingId }, { ...tickBody, currency: "EUR" });
    expect(res.status).toBe(201);
    expect(row().currency).toBe("USD");
  });

  it("the PATCH refuses a currency and changes nothing", async () => {
    await call(salesController.attachBuilding, { buildingId }, tickBody);
    const before = JSON.stringify(row());
    const res = await call(salesController.updateBuildingAttachment, { buildingId }, { currency: "EUR" });
    expect(res.status).toBe(400);
    expect(JSON.stringify(row())).toBe(before);
    expect(audits().map((a) => a.action)).toEqual(["CREATE"]);
    // Beside another field it is refused whole: nothing is half-applied.
    expect((await call(salesController.updateBuildingAttachment, { buildingId }, { costMinor: 1, currency: "EUR" })).status).toBe(400);
    expect(JSON.stringify(row())).toBe(before);
  });

  it("the schemas: the tick's output has no currency; the PATCH's has none either, and still takes cost and asking price", () => {
    const tick = buildingAttachSchema.safeParse({ ...tickBody, currency: "EUR" });
    expect(tick.success).toBe(true);
    expect(tick.success && "currency" in tick.data).toBe(false);
    expect(buildingAttachmentUpdateSchema.safeParse({ currency: "USD" }).success).toBe(false);
    expect(buildingAttachmentUpdateSchema.safeParse({ costMinor: 1, askingPriceMinor: 2, offerTerms: "Cash" }).success).toBe(true);
  });
});
