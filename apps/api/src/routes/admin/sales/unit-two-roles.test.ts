import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Brief 8 F, the hard part: ONE Unit, rented and for sale at once.
 *
 * Lives at the composition root (src/routes/**), the one place the code map lets pm and sales meet
 * (code-area-map.ts CODE_UNCHECKED_GLOBS; contracts §3). It drives the real wiring of binders/sales.ts:
 * the sales handlers with pm's tenancy reader handed in. It proves:
 *   - the Unit holds an active pm RentalUnit and an active sales SalesInventoryItem at the same time;
 *   - the tenant keeps the Lease: listing the Unit changes no Lease, Lease Tenant or Unit field;
 *   - the listing says the buyer buys subject to the tenancy, and until when, from pm's own rule;
 *   - each attach wrote one ROLE_ATTACHED Unit Event, labelled with its Module.
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { salesController } from "@/routes/nest/binders/sales";
// #194 (P2-15): a Unit's inventory attach, detach and periods are NestJS's; its controller is built as its module builds it.
import { SalesTitle } from "@/business/sales/title-chain/application/sales-title";
import { PrismaSalesTitle } from "@/business/sales/title-chain/infrastructure/prisma-sales-title";
import { SalesTitleController } from "@/business/sales/title-chain/presentation/sales-title.controller";
const nest = new SalesTitleController(new SalesTitle(new PrismaSalesTitle()));
const nestInventory = {
  attachInventory: (req: Request, res: Response) => nest.attachInventory(req, res),
  detachInventory: (req: Request, res: Response) => nest.detachInventory(req, res),
  listInventory: (req: Request, res: Response) => nest.listInventory(req, res),
};
import { attachRentalUnit, listRentalUnitPeriods } from "@/business/pm/rental-unit.service";
import { listInventoryItemPeriods } from "@/business/sales/inventory-item.service";
import { activePeriod } from "@/business/core/unit-roles";

const C = "c0000000000000000000000a";
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

function call(handler: (req: Request, res: Response) => unknown, params: object, body: object = {}, query: object = {}) {
  let status = 200;
  let out: { success: boolean; data?: Record<string, unknown>; code?: string } = { success: false };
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
  const req = { params, query, body, user: { id: "a1", companyId: C, role: "ADMIN" }, socket: { remoteAddress: "127.0.0.1" }, headers: {}, get: () => undefined };
  return Promise.resolve(handler(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body: out }));
}

let unitId: string;
let leaseId: string;

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD" });
  unitId = h.db.seed("unit", { companyId: C, unitNumber: "305", floorNumber: 3, isDeleted: false, status: "OCCUPIED" }).id as string;
  leaseId = h.db.seed("lease", {
    companyId: C, unitId, status: "ACTIVE", occupantType: "TENANT", isDeleted: false,
    startDate: d("2026-01-01"), endDate: d("2027-06-30"), rentAmount: 550,
  }).id as string;
  h.db.seed("leaseTenant", { companyId: C, leaseId, tenantId: "t0000000000000000000001a", isDeleted: false });
});

const snapshot = (...models: string[]) => JSON.stringify(models.map((m) => h.db.all(m)));

describe("one Unit holds an active RentalUnit and an active SalesInventoryItem at once (brief 8 F)", () => {
  it("is rented and listed at once; the lease is untouched; the listing is subject to the tenancy until its end", async () => {
    const pmBefore = snapshot("unit", "lease", "leaseTenant");

    await h.db.runner.$transaction((tx) => attachRentalUnit(tx, { companyId: C, unitId, effectiveFrom: d("2026-01-01") }));
    const attach = await call(nestInventory.attachInventory, { unitId }, { effectiveFrom: "2026-09-01" });
    expect(attach.status).toBe(201);
    const created = await call(salesController.create, {}, { unitId, askingPriceMinor: 12_500_000, state: "LISTED", availableFrom: "2026-10-01" });
    expect(created.status).toBe(201);

    // Both roles active on the same day, on the same unitId.
    const on = d("2026-11-07");
    const rental = activePeriod(await listRentalUnitPeriods(h.db.direct, C, unitId), on);
    const inventory = activePeriod(await listInventoryItemPeriods(h.db.direct, C, unitId), on);
    expect(rental?.unitId).toBe(unitId);
    expect(inventory?.unitId).toBe(unitId);

    // The tenant keeps the lease: nothing pm owns, and nothing on the Unit, moved.
    expect(snapshot("unit", "lease", "leaseTenant")).toBe(pmBefore);

    // The buyer buys subject to it: read through the composition root from pm's own occupancy rule.
    const got = await call(salesController.getOne, { listingId: created.body.data!.id as string });
    expect(got.body.data).toMatchObject({ state: "LISTED", askingPriceMinor: 12_500_000, currency: "USD", askingPrice: "$125,000.00", possession: "SUBJECT_TO_TENANCY", tenancyEndsOn: d("2027-06-30") });
    // No tenant, rent or lease identity crosses into the sales response (ADR-012 visibility).
    expect(JSON.stringify(got.body.data)).not.toMatch(new RegExp(`${leaseId}|t0000000000000000000001a|rentAmount`));

    const roles = h.db.all("unitEvent").map((e) => [e.unitId, e.type, e.module, e.sourceKind]);
    expect(roles).toEqual([
      [unitId, "ROLE_ATTACHED", "pm", "PM_RENTAL_UNIT"],
      [unitId, "ROLE_ATTACHED", "sales", "SALES_INVENTORY_ITEM"],
    ]);
  });

  it("an owner-occupier's lease is not a tenancy the buyer takes on, and a vacant unit is vacant possession", async () => {
    h.db.all("lease")[0].occupantType = "OWNER";
    await call(nestInventory.attachInventory, { unitId }, {});
    const created = await call(salesController.create, {}, { unitId, askingPriceMinor: 100 });
    expect(created.body.data).toMatchObject({ possession: "VACANT_POSSESSION", tenancyEndsOn: null });
    h.db.all("lease")[0].status = "TERMINATED";
    const listed = await call(salesController.list, {}, {}, { open: "true" });
    expect(listed.body.data).toMatchObject([{ possession: "VACANT_POSSESSION" }]);
  });

  it("an open-ended tenancy is subject to tenancy with no end date", async () => {
    h.db.all("lease")[0].endDate = null;
    await call(nestInventory.attachInventory, { unitId }, {});
    const created = await call(salesController.create, {}, { unitId, askingPriceMinor: 100 });
    expect(created.body.data).toMatchObject({ possession: "SUBJECT_TO_TENANCY", tenancyEndsOn: null });
  });

  it("answers rule failures with their codes, and writes an audit row per change", async () => {
    expect((await call(salesController.create, {}, { unitId, askingPriceMinor: 100 })).body.code).toBe("NO_INVENTORY_ITEM");
    expect((await call(salesController.create, {}, { unitId, askingPriceMinor: 10.5 })).status).toBe(400);
    await call(nestInventory.attachInventory, { unitId }, {});
    expect((await call(nestInventory.attachInventory, { unitId }, {})).body).toMatchObject({ code: "ALREADY_ATTACHED" });
    const created = await call(salesController.create, {}, { unitId, askingPriceMinor: 100, state: "LISTED" });
    expect((await call(nestInventory.detachInventory, { unitId }, {})).body).toMatchObject({ code: "OPEN_LISTING" });
    expect((await call(salesController.changeState, { listingId: created.body.data!.id }, { to: "UNDER_OFFER" })).status).toBe(400);
    expect((await call(salesController.changeState, { listingId: created.body.data!.id }, { to: "WITHDRAWN" })).body.data).toMatchObject({ state: "WITHDRAWN" });
    expect((await call(salesController.update, { listingId: created.body.data!.id }, { askingPriceMinor: 250 })).body.data).toMatchObject({ askingPriceMinor: 250 });
    expect((await call(nestInventory.detachInventory, { unitId }, {})).status).toBe(200);
    expect((await call(nestInventory.listInventory, { unitId })).body.data).toHaveLength(1);
    expect(h.db.all("auditLog").map((a) => `${a.action} ${a.entityType}`)).toEqual([
      "CREATE SALES_INVENTORY_ITEM",
      "CREATE SALES_LISTING",
      "UPDATE SALES_LISTING",
      "UPDATE SALES_LISTING",
      "UPDATE SALES_INVENTORY_ITEM",
    ]);
  });
});
