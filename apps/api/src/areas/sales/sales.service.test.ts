import { describe, expect, it } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";
import { attachInventoryItem, detachInventoryItem, listInventoryItemPeriods } from "./inventory-item.service";
import { createListing, listListings, transitionListing, updateListing, withPossession } from "./listing.service";
import { assertTransition, mayTransition, possessionOf } from "./listing-rules";

const C = "c0000000000000000000000a";
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

function setup() {
  const fake = new FakePrisma({ schema: true });
  const unit = fake.seed("unit", { companyId: C, unitNumber: "101", floorNumber: 1, isDeleted: false });
  return {
    fake,
    // The committed state is replaced on every commit, so take a fresh direct client each time.
    get db() {
      return fake.direct;
    },
    unitId: unit.id as string,
    run: fake.runner.$transaction,
  };
}

const rejects = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string; name: string }).code ?? (e as Error).name;
  }
  return "OK";
};

describe("sales inventory item: the sales role table (brief 8 F)", () => {
  it("attaches and detaches without touching the Unit, keeps every period, and writes a Unit Event for each", async () => {
    const env = setup();
    const { fake, unitId, run } = env;
    const unitBefore = JSON.stringify(fake.all("unit"));
    const a = await run((tx) => attachInventoryItem(tx, { companyId: C, unitId, effectiveFrom: d("2026-01-01"), byUserId: "u1" }));
    await run((tx) => detachInventoryItem(tx, { companyId: C, unitId, effectiveTo: d("2026-04-01") }));
    const b = await run((tx) => attachInventoryItem(tx, { companyId: C, unitId, effectiveFrom: d("2026-05-01") }));
    expect(b.id).not.toBe(a.id);
    const periods = await listInventoryItemPeriods(env.db, C, unitId);
    expect(periods.map((p) => [p.effectiveFrom.toISOString().slice(0, 10), p.effectiveTo?.toISOString().slice(0, 10) ?? null])).toEqual([
      ["2026-01-01", "2026-04-01"],
      ["2026-05-01", null],
    ]);
    expect(JSON.stringify(fake.all("unit"))).toBe(unitBefore);
    const events = fake.all("unitEvent");
    expect(events.map((e) => [e.type, e.module, e.sourceKind, e.sourceRef, (e.occurredOn as Date).toISOString().slice(0, 10)])).toEqual([
      ["ROLE_ATTACHED", "sales", "SALES_INVENTORY_ITEM", a.id, "2026-01-01"],
      ["ROLE_DETACHED", "sales", "SALES_INVENTORY_ITEM", a.id, "2026-04-01"],
      ["ROLE_ATTACHED", "sales", "SALES_INVENTORY_ITEM", b.id, "2026-05-01"],
    ]);
    expect(events.every((e) => e.origin === "RECORDED" && (e.personIds as string[]).length === 0)).toBe(true);
    expect((events[0].summary as { text: string }).text).toBe("Attached as sales inventory, from 2026-01-01");
  });

  it("refuses a second attach, a detach with none, a unit of another Company, and a deleted unit", async () => {
    const { fake, unitId, run } = setup();
    await run((tx) => attachInventoryItem(tx, { companyId: C, unitId, effectiveFrom: d("2026-01-01") }));
    expect(await rejects(run((tx) => attachInventoryItem(tx, { companyId: C, unitId, effectiveFrom: d("2026-02-01") })))).toBe("ALREADY_ATTACHED");
    const other = fake.seed("unit", { companyId: C, unitNumber: "102", floorNumber: 1, isDeleted: false });
    expect(await rejects(run((tx) => detachInventoryItem(tx, { companyId: C, unitId: other.id as string, effectiveTo: d("2026-02-01") })))).toBe("NOT_ATTACHED");
    expect(await rejects(run((tx) => attachInventoryItem(tx, { companyId: "c000000000000000000000bb", unitId, effectiveFrom: d("2026-01-01") })))).toBe("UnitNotFoundError");
    const gone = fake.seed("unit", { companyId: C, unitNumber: "103", floorNumber: 1, isDeleted: true });
    expect(await rejects(run((tx) => attachInventoryItem(tx, { companyId: C, unitId: gone.id as string, effectiveFrom: d("2026-01-01") })))).toBe("UnitNotFoundError");
    // A refused write leaves no row and no event behind.
    expect(fake.all("salesInventoryItem")).toHaveLength(1);
    expect(fake.all("unitEvent")).toHaveLength(1);
  });

  it("refuses to detach while a listing is open, and allows it once the listing is withdrawn", async () => {
    const env = setup();
    const { unitId, run } = env;
    await run((tx) => attachInventoryItem(tx, { companyId: C, unitId, effectiveFrom: d("2026-01-01") }));
    const l = await run((tx) => createListing(tx, { companyId: C, unitId, askingPriceMinor: 12_500_000, currency: "USD", state: "LISTED" }));
    expect(await rejects(run((tx) => detachInventoryItem(tx, { companyId: C, unitId, effectiveTo: d("2026-03-01") })))).toBe("OPEN_LISTING");
    await run((tx) => transitionListing(tx, { companyId: C, listingId: l.id, to: "WITHDRAWN", by: "STAFF" }));
    await run((tx) => detachInventoryItem(tx, { companyId: C, unitId, effectiveTo: d("2026-03-01") }));
    expect((await listInventoryItemPeriods(env.db, C, unitId))[0].effectiveTo).toEqual(d("2026-03-01"));
  });
});

describe("sales listing (brief 8 F)", () => {
  it("needs an open inventory item, an integer price in minor units, and one open listing at a time", async () => {
    const { unitId, run } = setup();
    expect(await rejects(run((tx) => createListing(tx, { companyId: C, unitId, askingPriceMinor: 100, currency: "USD" })))).toBe("NO_INVENTORY_ITEM");
    await run((tx) => attachInventoryItem(tx, { companyId: C, unitId, effectiveFrom: d("2026-01-01") }));
    for (const bad of [0, -5, 10.5, Number.NaN, 2 ** 53]) {
      expect(await rejects(run((tx) => createListing(tx, { companyId: C, unitId, askingPriceMinor: bad, currency: "USD" })))).toBe("BAD_PRICE");
    }
    const l = await run((tx) => createListing(tx, { companyId: C, unitId, askingPriceMinor: 9_999_999, currency: "USD", availableFrom: d("2026-02-01") }));
    expect(l).toMatchObject({ state: "DRAFT", askingPriceMinor: 9_999_999, currency: "USD" });
    expect(l.listedAt ?? null).toBeNull();
    expect(await rejects(run((tx) => createListing(tx, { companyId: C, unitId, askingPriceMinor: 100, currency: "USD" })))).toBe("OPEN_LISTING_EXISTS");
  });

  it("moves through its explicit states: staff moves and deal moves are separate, and SOLD is terminal", async () => {
    const env = setup();
    const { unitId, run } = env;
    await run((tx) => attachInventoryItem(tx, { companyId: C, unitId, effectiveFrom: d("2026-01-01") }));
    const l = await run((tx) => createListing(tx, { companyId: C, unitId, askingPriceMinor: 5_000_000, currency: "USD" }));
    const go = (to: "LISTED" | "UNDER_OFFER" | "WITHDRAWN" | "SOLD", by: "STAFF" | "DEAL") => run((tx) => transitionListing(tx, { companyId: C, listingId: l.id, to, by, now: d("2026-02-01") }));
    expect(await rejects(go("UNDER_OFFER", "STAFF"))).toBe("BAD_TRANSITION");
    expect((await go("LISTED", "STAFF"))?.listedAt).toEqual(d("2026-02-01"));
    expect(await rejects(go("UNDER_OFFER", "STAFF"))).toBe("BAD_TRANSITION");
    expect((await go("UNDER_OFFER", "DEAL"))?.state).toBe("UNDER_OFFER");
    expect(await rejects(go("WITHDRAWN", "STAFF"))).toBe("BAD_TRANSITION");
    expect(await rejects(run((tx) => updateListing(tx, { companyId: C, listingId: l.id, askingPriceMinor: 1 })))).toBe("PRICE_FROZEN");
    expect((await go("LISTED", "DEAL"))?.state).toBe("LISTED");
    expect((await go("UNDER_OFFER", "DEAL"))?.state).toBe("UNDER_OFFER");
    expect((await go("SOLD", "DEAL"))?.state).toBe("SOLD");
    for (const to of ["LISTED", "WITHDRAWN", "UNDER_OFFER"] as const) {
      expect(await rejects(go(to, "STAFF"))).toBe("BAD_TRANSITION");
      expect(await rejects(go(to, "DEAL"))).toBe("BAD_TRANSITION");
    }
    expect((await listListings(env.db, { companyId: C, open: true })).total).toBe(0);
    expect((await listListings(env.db, { companyId: C, state: "SOLD" })).rows.map((r) => r.id)).toEqual([l.id]);
  });

  it("can be withdrawn, repriced and relisted, but not relisted once the unit left sales inventory", async () => {
    const { unitId, run } = setup();
    await run((tx) => attachInventoryItem(tx, { companyId: C, unitId, effectiveFrom: d("2026-01-01") }));
    const l = await run((tx) => createListing(tx, { companyId: C, unitId, askingPriceMinor: 5_000_000, currency: "USD", state: "LISTED" }));
    await run((tx) => transitionListing(tx, { companyId: C, listingId: l.id, to: "WITHDRAWN", by: "STAFF" }));
    expect((await run((tx) => updateListing(tx, { companyId: C, listingId: l.id, askingPriceMinor: 4_750_050 })))?.askingPriceMinor).toBe(4_750_050);
    expect((await run((tx) => transitionListing(tx, { companyId: C, listingId: l.id, to: "LISTED", by: "STAFF" })))?.state).toBe("LISTED");
    await run((tx) => transitionListing(tx, { companyId: C, listingId: l.id, to: "WITHDRAWN", by: "STAFF" }));
    await run((tx) => detachInventoryItem(tx, { companyId: C, unitId, effectiveTo: d("2026-03-01") }));
    expect(await rejects(run((tx) => transitionListing(tx, { companyId: C, listingId: l.id, to: "LISTED", by: "STAFF" })))).toBe("NO_INVENTORY_ITEM");
  });

  it("is scoped to its Company", async () => {
    const env = setup();
    const { unitId, run } = env;
    await run((tx) => attachInventoryItem(tx, { companyId: C, unitId, effectiveFrom: d("2026-01-01") }));
    const l = await run((tx) => createListing(tx, { companyId: C, unitId, askingPriceMinor: 100, currency: "USD" }));
    expect(await run((tx) => transitionListing(tx, { companyId: "c000000000000000000000bb", listingId: l.id, to: "LISTED", by: "STAFF" }))).toBeNull();
    expect((await listListings(env.db, { companyId: "c000000000000000000000bb" })).total).toBe(0);
  });

  it("reads possession through the injected reader only, once per unit, and says UNKNOWN without one", async () => {
    const { unitId, run } = setup();
    await run((tx) => attachInventoryItem(tx, { companyId: C, unitId, effectiveFrom: d("2026-01-01") }));
    const l = await run((tx) => createListing(tx, { companyId: C, unitId, askingPriceMinor: 100, currency: "USD" }));
    let calls = 0;
    const read = async () => (calls++, { subjectToTenancy: true, tenancyEndsOn: d("2027-06-30") });
    const [v] = await withPossession([l, l], read);
    expect(v).toMatchObject({ possession: "SUBJECT_TO_TENANCY", tenancyEndsOn: d("2027-06-30") });
    expect(calls).toBe(1);
    expect((await withPossession([l]))[0]).toMatchObject({ possession: "UNKNOWN", tenancyEndsOn: null });
    expect(possessionOf({ subjectToTenancy: false, tenancyEndsOn: null })).toEqual({ possession: "VACANT_POSSESSION", tenancyEndsOn: null });
  });

  it("transition table: every staff move is not a deal move, and the reverse", () => {
    expect(mayTransition("DRAFT", "LISTED", "STAFF")).toBe(true);
    expect(mayTransition("DRAFT", "LISTED", "DEAL")).toBe(false);
    expect(() => assertTransition("LISTED", "UNDER_OFFER", "STAFF")).toThrow(/Only a deal can make that change/);
    expect(() => assertTransition("LISTED", "WITHDRAWN", "DEAL")).toThrow(/Only staff can make that change/);
  });
});
