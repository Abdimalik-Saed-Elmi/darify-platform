import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { openStock, withStockTransaction } from "./stock.service";
import { previewSupplyUsage, recordSupplyUsage } from "./supply-usage.service";

/**
 * Brief 17, ledger read A2 (the owner's ruling of 13 November 2026): a Supply usage's "Charge to
 * Owner" is owed only for a Unit in Property Management. "A charge is owed because a service was
 * agreed, never because someone owns something."
 *
 * Dayax has a Property Management period; flat 7 holds a role, flat 1 (Hodan's) does not. Waberi is
 * the CONTROL: no period and no role row, charged by ownership as before. The world and the calls
 * are those of supply-usage.service.test.ts (the in-memory client without the schema). Written to
 * FAIL on the parent (stock used on flat 1 is debited to Hodan) and PASS after. Every name and
 * number is invented.
 */

const C = "c1";

function setup() {
  const db = new FakePrisma();
  db.defaults.stockBatch = { expiresAt: null, reference: null, notes: null, recordedById: null };
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.seed("company", { id: C, name: "Invented Homes", timezone: "Africa/Mogadishu" });
  db.seed("inventoryItem", { id: "s1", companyId: C, name: "Pipe tape", isDeleted: false, isActive: true, quantityOnHand: 0, stockOpenedAt: null });
  db.seed("building", { id: "dayax", companyId: C });
  db.seed("building", { id: "waberi", companyId: C });
  for (const [id, buildingId, unitNumber, ownerId, name] of [
    ["flat1", "dayax", "1", "hodan", "Hodan"],
    ["flat7", "dayax", "7", "zahra", "Zahra"],
    ["w1", "waberi", "W1", "maryan", "Maryan"],
  ] as const) {
    db.seed("unit", { id, companyId: C, buildingId, unitNumber, isDeleted: false });
    db.seed("user", { id: ownerId, name });
    db.seed("ownership", { companyId: C, unitId: id, ownerId, isActive: true, isDeleted: false, startDate: new Date("2025-01-01") });
  }
  // The tick: Dayax is in Property Management from 10 August 2026, with flat 7 only.
  db.seed("pmBuildingAttachment", { id: "att", companyId: C, buildingId: "dayax", effectiveFrom: new Date("2026-08-10T00:00:00Z"), effectiveTo: null, openSlot: "OPEN" });
  db.seed("rentalUnit", { id: "role7", companyId: C, unitId: "flat7", effectiveFrom: new Date("2026-08-10T00:00:00Z"), effectiveTo: null });
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withStockTransaction(work, { client: db.runner });
  const ref = { companyId: C, kind: "SUPPLY" as const, itemId: "s1" };
  return { db, run, ref };
}

/** 10 at $2. */
const stocked = async (ctx: ReturnType<typeof setup>) => {
  await ctx.run((tx) => openStock(tx, { ...ctx.ref, plan: { quantity: 10, costPerUnit: 2, receivedAt: new Date("2026-09-01"), costMissing: false } }));
};

const usedAt = new Date("2026-11-12T09:00:00Z");
const base = { companyId: C, itemId: "s1", usedAt, recordedById: "staff1" };

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; statusCode?: number; message: string };
    return { code: err.code, status: err.statusCode, message: err.message };
  }
  return { code: "OK", status: 200, message: "" };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-13T09:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("brief 17 A2: a Supply usage is charged to the owner only for a Unit in Property Management", () => {
  it("flat 1 (no role, in a building with a period) is refused by name; no Owner Ledger row, and no stock is drawn", async () => {
    const ctx = setup();
    await stocked(ctx);
    const out = await refusal(ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 3, unitId: "flat1", chargeToOwner: true })));
    expect(out).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", status: 409 });
    expect(out.message).toBe(
      "Unit 1 is not in Property Management on the date of this work, so its owner cannot be charged for it. An owner is charged because a service was agreed, not because they own the unit. Record the cost without charging the owner. Nothing was changed.",
    );
    expect(ctx.db.all("ownerLedgerTransaction")).toEqual([]);
    expect(ctx.db.all("inventoryUsage")).toEqual([]);
    expect(ctx.db.all("stockBatchDraw")).toEqual([]);
    expect(ctx.db.all("inventoryItem")[0].quantityOnHand).toBe(10);
  });

  it("the same usage WITHOUT the charge is recorded, as the Company's own cost", async () => {
    const ctx = setup();
    await stocked(ctx);
    const result = await ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 3, unitId: "flat1" }));
    expect(result.usage).toMatchObject({ unitId: "flat1", chargedToOwner: false, totalCost: 6 });
    expect(result.ownerCharge).toBeNull();
    expect(ctx.db.all("ownerLedgerTransaction")).toEqual([]);
  });

  it("flat 7 (a role in force) is charged to its owner as before", async () => {
    const ctx = setup();
    await stocked(ctx);
    const result = await ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 3, unitId: "flat7", chargeToOwner: true }));
    expect(result.ownerCharge).toMatchObject({ ownerId: "zahra", unitId: "flat7", amount: 6 });
    expect(ctx.db.all("ownerLedgerTransaction")).toMatchObject([{ ownerId: "zahra", unitId: "flat7", type: "OWNER_CHARGE", amount: 6 }]);
  });

  it("THE CONTROL: Waberi has no period, so its owner is charged by ownership exactly as before; and so is flat 1 had Dayax never been ticked", async () => {
    const ctx = setup();
    await stocked(ctx);
    const result = await ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 3, unitId: "w1", chargeToOwner: true }));
    expect(result.ownerCharge).toMatchObject({ ownerId: "maryan", unitId: "w1", amount: 6 });
    ctx.db.state.collections.set("pmBuildingAttachment", []);
    ctx.db.state.collections.set("rentalUnit", []);
    const again = await ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 2, unitId: "flat1", chargeToOwner: true }));
    expect(again.ownerCharge).toMatchObject({ ownerId: "hodan", unitId: "flat1", amount: 4 });
  });

  it("the form's preview offers the box only where the service would accept it", async () => {
    const ctx = setup();
    await stocked(ctx);
    const preview = (unitId: string, at?: Date) => previewSupplyUsage(ctx.db.direct, { companyId: C, itemId: "s1", quantity: 1, unitId, usedAt: at });
    expect(await preview("flat1")).toMatchObject({ unitId: "flat1", owner: { id: "hodan" }, canChargeToOwner: false });
    expect(await preview("flat7")).toMatchObject({ unitId: "flat7", owner: { id: "zahra" }, canChargeToOwner: true });
    expect(await preview("w1")).toMatchObject({ unitId: "w1", owner: { id: "maryan" }, canChargeToOwner: true });
    // A role ended three days ago: no longer offered.
    Object.assign(ctx.db.all("rentalUnit")[0], { effectiveTo: new Date("2026-11-10T00:00:00Z") });
    expect(await preview("flat7")).toMatchObject({ canChargeToOwner: false });
    // Ledger review F4: for stock used on 5 November, while the role was in force, the box is offered.
    expect(await preview("flat7", new Date("2026-11-05T09:00:00Z"))).toMatchObject({ canChargeToOwner: true });
  });

  it("ledger review F4: the day the stock was USED decides, not the day it is recorded", async () => {
    const ctx = setup();
    await stocked(ctx);
    // Flat 1 joins Property Management on 12 November; flat 7 leaves on 12 November. Today is the 13th.
    ctx.db.seed("rentalUnit", { id: "role1", companyId: C, unitId: "flat1", effectiveFrom: new Date("2026-11-12T00:00:00Z"), effectiveTo: null });
    Object.assign(ctx.db.all("rentalUnit").find((r) => r.id === "role7")!, { effectiveTo: new Date("2026-11-12T00:00:00Z") });
    const on = (d: string) => new Date(`${d}T09:00:00Z`);

    // Stock used on flat 1 on the 11th, before any service was agreed: refused, although flat 1 is in today.
    expect(await refusal(ctx.run((tx) => recordSupplyUsage(tx, { ...base, usedAt: on("2026-11-11"), quantity: 1, unitId: "flat1", chargeToOwner: true })))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", status: 409 });
    // Used on the 12th: Hodan's to pay.
    expect((await ctx.run((tx) => recordSupplyUsage(tx, { ...base, usedAt: on("2026-11-12"), quantity: 1, unitId: "flat1", chargeToOwner: true }))).ownerCharge).toMatchObject({ ownerId: "hodan", amount: 2 });
    // Used on flat 7 on the 11th, under Zahra's agreement: charged though flat 7 has since left.
    expect((await ctx.run((tx) => recordSupplyUsage(tx, { ...base, usedAt: on("2026-11-11"), quantity: 1, unitId: "flat7", chargeToOwner: true }))).ownerCharge).toMatchObject({ ownerId: "zahra", amount: 2 });
    // Used on flat 7 on the 12th, after it left: refused.
    expect(await refusal(ctx.run((tx) => recordSupplyUsage(tx, { ...base, usedAt: on("2026-11-12"), quantity: 1, unitId: "flat7", chargeToOwner: true })))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT" });
  });
});
