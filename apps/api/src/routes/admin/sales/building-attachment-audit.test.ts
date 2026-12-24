import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Brief 16 review fix F3, driven through the real wiring of binders/sales.ts (as unit-two-roles.test.ts):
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
import { salesController } from "@/routes/nest/binders/sales";
import { AddBuildingTitleEvidence, CreateBuildingTitleChains, EndSalesBuilding, ReadSalesBuildingPeriods } from "@/business/sales/building-door/application/sales-building-door";
import { PrismaSalesBuildingDoor } from "@/business/sales/building-door/infrastructure/prisma-sales-building-door";
import { SalesBuildingDoorController } from "@/business/sales/building-door/presentation/sales-building-door.controller";

// #110 (P2-12): the periods read is NestJS's; the controller is built here as its module builds it.
const salesDoor = (() => { const s = new PrismaSalesBuildingDoor(); return new SalesBuildingDoorController(new ReadSalesBuildingPeriods(s), new EndSalesBuilding(s), new CreateBuildingTitleChains(s), new AddBuildingTitleEvidence(s)); })();
const listBuildingAttachments = (req: Request, res: Response) => salesDoor.list(req as never, res);
import { buildingAttachmentUpdateSchema, buildingAttachSchema } from "@/business/sales/sales.validation";

const C = "c0000000000000000000000a";
/**
 * The SELLER, required on the tick since the owner's ruling of 18 November 2026, 21:10 (section 10.2:
 * one owner record, and the kind is the attachment). Seeded below, because the handler resolves it
 * before it opens the transaction and the service checks it is this company's and live.
 */
const SELLER = "d0000000000000000000000a";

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
const tickBody = { effectiveFrom: "2026-01-01", sellMode: "UNIT_BY_UNIT", capacity: "PRINCIPAL", costMinor: 500_000_00, description: "Ten flats", ownerPersonId: SELLER };
const audits = () => h.db.all("auditLog").filter((a) => a.entityType === "SALES_BUILDING_ATTACHMENT");
const row = () => h.db.all("salesBuildingAttachment")[0];

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Hamar Homes", currency: "USD", timezone: "Africa/Mogadishu" });
  buildingId = h.db.seed("building", { companyId: C, name: "Hodan Tower", isDeleted: false }).id as string;
  for (const unitNumber of ["101", "102"]) h.db.seed("unit", { companyId: C, buildingId, unitNumber, floorNumber: 1, isDeleted: false });
  h.db.seed("person", { id: SELLER, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false });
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

  /**
   * THE SELLER, from the request body to the row (the owner's ruling of 18 November 2026, 21:10
   * section 5). Here rather than in a file of its own, because this is where the sales tick is driven
   * through its real handler. The first version of this work had the field on the form, the rule in
   * core, and zod silently stripping it in between - so the body a form sends is what is driven.
   */
  it("the seller is required, recorded on the row, and changed with the before-image as its history", async () => {
    // No seller: refused, and nothing is written.
    const { ownerPersonId: _omit, ...noSeller } = tickBody;
    const refused = await call(salesController.attachBuilding, { buildingId }, noSeller);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("OWNER_REQUIRED");
    expect(String(refused.body.error)).toContain("seller");
    expect(h.db.all("salesBuildingAttachment")).toEqual([]);
    expect(h.db.all("salesInventoryItem")).toEqual([]);

    // With a seller: recorded on the row and returned by the read, with their name.
    expect((await call(salesController.attachBuilding, { buildingId }, tickBody)).status).toBe(201);
    expect(row()).toMatchObject({ ownerPersonId: SELLER });
    const listed = (await call(listBuildingAttachments, { buildingId })).body.data as { periods: Array<Record<string, unknown>> };
    expect(listed.periods[0]).toMatchObject({ ownerPersonId: SELLER, ownerName: "Hodan Yusuf", ownerIsCompanySelf: false });

    // The seller is UNDATED (section 10.4), so a change is an amend in place and the audit row's
    // before-image is where "who it was" lives.
    const other = h.db.seed("person", { id: "d0000000000000000000000b", companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Cali Nuur", isDeleted: false });
    const patched = await call(salesController.updateBuildingAttachment, { buildingId }, { ownerPersonId: other.id });
    expect(patched.status).toBe(200);
    expect(row()).toMatchObject({ ownerPersonId: other.id });
    const audit = audits().find((a) => a.action === "UPDATE");
    expect((audit?.oldData as { ownerPersonId?: string })?.ownerPersonId).toBe(SELLER);
    expect(String(audit?.description)).toContain("Cali Nuur");

    // A seller who is not this company's live Person is refused, and the row does not move.
    const theirs = h.db.seed("person", { id: "d00000000000000000000099", companyId: "c000000000000000000000bb", kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Theirs", isDeleted: false });
    expect((await call(salesController.updateBuildingAttachment, { buildingId }, { ownerPersonId: theirs.id })).body.code).toBe("OWNER_NOT_FOUND");
    expect(row()).toMatchObject({ ownerPersonId: other.id });
  });

  it("the schemas: the tick's output has no currency; the PATCH's has none either, and still takes cost and asking price", () => {
    const tick = buildingAttachSchema.safeParse({ ...tickBody, currency: "EUR" });
    expect(tick.success).toBe(true);
    expect(tick.success && "currency" in tick.data).toBe(false);
    expect(buildingAttachmentUpdateSchema.safeParse({ currency: "USD" }).success).toBe(false);
    expect(buildingAttachmentUpdateSchema.safeParse({ costMinor: 1, askingPriceMinor: 2, offerTerms: "Cash" }).success).toBe(true);
  });
});
