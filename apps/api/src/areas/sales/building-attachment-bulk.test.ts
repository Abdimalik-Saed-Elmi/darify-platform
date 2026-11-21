import { describe, expect, it } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";
import { attachInventoryItem, detachInventoryItem } from "./inventory-item.service";
import { attachSalesBuilding, endSalesBuilding, listSalesBuildingAttachmentPeriods, readSalesBuildingPeriods, updateSalesBuildingAttachment } from "./building-attachment.service";

/**
 * Brief 16 SA: the sales building attachment's bulk work (contract 3.1). The fake returns the WHOLE row
 * whatever `select` says, so rows are checked with toMatchObject, never by their key list.
 */

const C = "c0000000000000000000000a";
/**
 * The SELLER, required with the tick since the owner's ruling of 18 November 2026, 21:10
 * (BUILDINGS-AND-OWNERS section 10.2: one owner record, and the kind is the attachment). A core
 * Person, seeded below because the write checks it is this company's and live, and the administrator
 * who recorded it.
 */
const SELLER = "d0000000000000000000000a";
const SELLER_ACTOR = { userId: "u1", role: "ADMIN", companyId: C };

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const day = (x: unknown) => (x instanceof Date ? x.toISOString().slice(0, 10) : x);

function setup() {
  const fake = new FakePrisma({ schema: true });
  fake.seed("person", { id: SELLER, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false });
  const tower = fake.seed("building", { companyId: C, name: "Hodan Tower", isDeleted: false });
  const other = fake.seed("building", { companyId: C, name: "Kaah Court", isDeleted: false });
  const unit = (buildingId: string, unitNumber: string) => fake.seed("unit", { companyId: C, buildingId, unitNumber, floorNumber: 1, isDeleted: false }).id as string;
  const u101 = unit(tower.id as string, "101");
  const u102 = unit(tower.id as string, "102");
  const u103 = unit(tower.id as string, "103");
  const foreign = unit(other.id as string, "9A");
  return {
    fake,
    get db() {
      return fake.direct;
    },
    run: fake.runner.$transaction,
    buildingId: tower.id as string,
    emptyBuildingId: fake.seed("building", { companyId: C, name: "Empty", isDeleted: false }).id as string,
    u101,
    u102,
    u103,
    foreign,
  };
}
type Env = ReturnType<typeof setup>;

const base = { companyId: C, ownerPersonId: SELLER, actor: SELLER_ACTOR, sellMode: "UNIT_BY_UNIT" as const, capacity: "PRINCIPAL" as const, currency: "USD" };
const attach = (env: Env, over: Record<string, unknown> = {}) =>
  env.run((tx) => attachSalesBuilding(tx, { ...base, buildingId: env.buildingId, effectiveFrom: d("2026-01-01"), costMinor: 500_000_00, ...over }));

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const x = e as { code?: string; name: string; message: string; details?: unknown };
    return { code: x.code ?? x.name, message: x.message, details: x.details };
  }
  return { code: "OK", message: "", details: undefined };
};

const openItems = (env: Env) => env.fake.all("salesInventoryItem").filter((i) => i.effectiveTo == null);

describe("attachSalesBuilding: the tick", () => {
  it("opens the period and attaches every unit's inventory item once, with its Unit Event", async () => {
    const env = setup();
    const r = await attach(env);
    expect(r.attachment).toMatchObject({ companyId: C, buildingId: env.buildingId, sellMode: "UNIT_BY_UNIT", capacity: "PRINCIPAL", costMinor: 500_000_00, effectiveTo: null });
    expect(r.attachedUnitIds.sort()).toEqual([env.u101, env.u102, env.u103].sort());
    const items = env.fake.all("salesInventoryItem");
    expect(items).toHaveLength(3);
    expect(items.map((i) => i.unitId).sort()).toEqual([env.u101, env.u102, env.u103].sort());
    for (const i of items) expect(i).toMatchObject({ companyId: C, effectiveTo: null });
    expect(items.map((i) => day(i.effectiveFrom))).toEqual(["2026-01-01", "2026-01-01", "2026-01-01"]);
    expect(env.fake.all("unitEvent").filter((e) => e.type === "ROLE_ATTACHED")).toHaveLength(3);
    expect(env.fake.all("salesBuildingAttachment")).toHaveLength(1);
  });

  it("a unit that already has an open item is left as it is, not attached twice", async () => {
    const env = setup();
    await env.run((tx) => attachInventoryItem(tx, { companyId: C, unitId: env.u102, effectiveFrom: d("2025-12-01") }));
    const r = await attach(env);
    expect(r.alreadyInSalesUnitIds).toEqual([env.u102]);
    expect(r.attachedUnitIds.sort()).toEqual([env.u101, env.u103].sort());
    expect(env.fake.all("salesInventoryItem").filter((i) => i.unitId === env.u102)).toHaveLength(1);
  });

  it("takes a subset when unitIds is given", async () => {
    const env = setup();
    const r = await attach(env, { unitIds: [env.u101, env.u103, env.u101] });
    expect(r.attachedUnitIds.sort()).toEqual([env.u101, env.u103].sort());
    expect(openItems(env).map((i) => i.unitId).sort()).toEqual([env.u101, env.u103].sort());
  });

  it("refuses a unit of another building, naming it by number, and writes nothing", async () => {
    const env = setup();
    const before = JSON.stringify([env.fake.all("salesBuildingAttachment"), env.fake.all("salesInventoryItem"), env.fake.all("unitEvent")]);
    const r = await refusal(attach(env, { unitIds: [env.u101, env.foreign] }));
    expect(r.code).toBe("UNIT_NOT_IN_BUILDING");
    expect(r.message).toContain("9A");
    expect(r.details).toEqual({ units: [{ unitId: env.foreign, unitNumber: "9A" }] });
    expect(JSON.stringify([env.fake.all("salesBuildingAttachment"), env.fake.all("salesInventoryItem"), env.fake.all("unitEvent")])).toBe(before);
    expect(env.fake.all("salesBuildingAttachment")).toEqual([]);
    expect(env.fake.all("salesInventoryItem")).toEqual([]);
  });

  it("refuses a building with no units, a second open period, and a building of another Company", async () => {
    const env = setup();
    expect((await refusal(attach(env, { buildingId: env.emptyBuildingId }))).code).toBe("BUILDING_HAS_NO_UNITS");
    expect(env.fake.all("salesBuildingAttachment")).toEqual([]);
    await attach(env);
    expect((await refusal(attach(env, { effectiveFrom: d("2026-02-01") }))).code).toBe("ALREADY_ATTACHED");
    expect(env.fake.all("salesBuildingAttachment")).toHaveLength(1);
    expect((await refusal(attach(env, { companyId: "c000000000000000000000bb" }))).code).toBe("BuildingNotFoundError");
  });
});

describe("updateSalesBuildingAttachment: the descriptive fields of the open period", () => {
  it("changes only what is given; the building and the dates stay", async () => {
    const env = setup();
    const { attachment } = await attach(env, { description: "Ten flats" });
    const { before, attachment: row } = await env.run((tx) => updateSalesBuildingAttachment(tx, { actor: SELLER_ACTOR, companyId: C, buildingId: env.buildingId, fields: { askingPriceMinor: 700_000_00, offerTerms: "Cash only", capacity: "AGENT" } }));
    // Ledger review F3: the row as it was comes back beside it, for the audit's before-image.
    expect(before).toMatchObject({ id: attachment.id, askingPriceMinor: null, offerTerms: null, capacity: "PRINCIPAL", costMinor: 500_000_00 });
    expect(row).toMatchObject({ id: attachment.id, buildingId: env.buildingId, askingPriceMinor: 700_000_00, offerTerms: "Cash only", capacity: "AGENT", description: "Ten flats", costMinor: 500_000_00 });
    expect(day(row.effectiveFrom)).toBe("2026-01-01");
  });

  /**
   * The administrator's, in the SERVICE and not only at the route: this is the path that changes who
   * the company sells for. It was the one write in the group checking in only one place, and a planted
   * removal of the check reddened nothing until this case existed.
   */
  it("is refused for anybody but the company's administrator, and changes nothing", async () => {
    const env = setup();
    await attach(env, { description: "Ten flats" });
    const before = JSON.stringify(env.fake.all("salesBuildingAttachment"));
    for (const actor of [{ ...SELLER_ACTOR, role: "MANAGER" }, { ...SELLER_ACTOR, companyId: "c000000000000000000000bb" }]) {
      const r = await refusal(env.run((tx) => updateSalesBuildingAttachment(tx, { actor, companyId: C, buildingId: env.buildingId, fields: { description: "x" } })));
      expect(r.code).toBe("NOT_COMPANY_ADMIN");
    }
    expect(JSON.stringify(env.fake.all("salesBuildingAttachment"))).toBe(before);
  });

  it("is refused when the building is not in sales", async () => {
    const env = setup();
    expect((await refusal(env.run((tx) => updateSalesBuildingAttachment(tx, { actor: SELLER_ACTOR, companyId: C, buildingId: env.buildingId, fields: { description: "x" } })))).code).toBe("NOT_ATTACHED");
  });
});

describe("endSalesBuilding", () => {
  const seedListing = (env: Env, unitId: string, state: string) => {
    const item = env.fake.all("salesInventoryItem").find((i) => i.unitId === unitId)!;
    return env.fake.seed("listing", { companyId: C, unitId, salesInventoryItemId: item.id, state, askingPriceMinor: 100_000_00, currency: "USD", stateChangedAt: d("2026-02-01") });
  };
  const seedDeal = (env: Env, unitId: string, listingId: string, state: string, extra: Record<string, unknown> = {}) =>
    env.fake.seed("deal", { companyId: C, unitId, listingId, buyerPersonId: "b0000000000000000000000a", state, offerPriceMinor: 90_000_00, currency: "USD", depositMinor: 0, stateChangedAt: d("2026-02-10"), version: 0, ...extra });
  const end = (env: Env, to = "2026-04-01") => env.run((tx) => endSalesBuilding(tx, { companyId: C, buildingId: env.buildingId, effectiveTo: d(to) }));

  it("is refused with an open listing, and names the unit; nothing changes", async () => {
    const env = setup();
    await attach(env);
    seedListing(env, env.u102, "LISTED");
    const before = JSON.stringify([env.fake.all("salesBuildingAttachment"), env.fake.all("salesInventoryItem")]);
    const r = await refusal(end(env));
    expect(r.code).toBe("BUILDING_HAS_OPEN_SALES");
    expect(r.message).toContain("102");
    expect(r.details).toEqual({ units: [{ unitId: env.u102, unitNumber: "102", reasons: ["OPEN_LISTING"] }] });
    expect(JSON.stringify([env.fake.all("salesBuildingAttachment"), env.fake.all("salesInventoryItem")])).toBe(before);
  });

  it("is refused with an unfinished deal or an unresolved hold, and a cleared hold or a finished deal does not block", async () => {
    const env = setup();
    await attach(env);
    const sold = seedListing(env, env.u101, "SOLD");
    seedDeal(env, env.u101, sold.id as string, "CLOSED", { agreedPriceMinor: 95_000_00 });
    const inClosing = seedListing(env, env.u102, "WITHDRAWN");
    seedDeal(env, env.u102, inClosing.id as string, "CLOSING");
    const third = seedListing(env, env.u103, "WITHDRAWN");
    env.fake.seed("doubleSaleHold", { companyId: C, dealId: "d0000000000000000000000a", unitId: env.u103, status: "OPEN", fingerprint: "f1", matchKinds: [], matches: [], record: {}, raisedAt: d("2026-02-12") });
    expect(third.id).toBeTruthy();
    const r = await refusal(end(env));
    expect(r.code).toBe("BUILDING_HAS_OPEN_SALES");
    expect((r.details as { units: Array<{ unitNumber: string; reasons: string[] }> }).units.map((u) => [u.unitNumber, u.reasons])).toEqual([
      ["102", ["UNFINISHED_DEAL"]],
      ["103", ["UNRESOLVED_HOLD"]],
    ]);
  });

  it("closes every still-open inventory item and the period when nothing is open", async () => {
    const env = setup();
    const { attachment } = await attach(env);
    const sold = seedListing(env, env.u101, "SOLD");
    seedDeal(env, env.u101, sold.id as string, "CLOSED", { agreedPriceMinor: 95_000_00 });
    env.fake.seed("doubleSaleHold", { companyId: C, dealId: "d0000000000000000000000a", unitId: env.u102, status: "RESOLVED", resolution: "CLEARED", fingerprint: "f2", matchKinds: [], matches: [], record: {}, raisedAt: d("2026-02-12") });
    const r = await end(env);
    expect(r.attachment).toMatchObject({ id: attachment.id, buildingId: env.buildingId });
    expect(day(r.attachment.effectiveTo)).toBe("2026-04-01");
    expect(r.detachedUnitIds.sort()).toEqual([env.u101, env.u102, env.u103].sort());
    expect(openItems(env)).toEqual([]);
    for (const i of env.fake.all("salesInventoryItem")) expect(day(i.effectiveTo)).toBe("2026-04-01");
    expect(env.fake.all("unitEvent").filter((e) => e.type === "ROLE_DETACHED")).toHaveLength(3);
    expect(openItems(env)).toHaveLength(0);
  });

  it("a second period after an end is a new row and the first is untouched", async () => {
    const env = setup();
    const first = (await attach(env)).attachment;
    await end(env);
    const firstAfterEnd = JSON.stringify((await listSalesBuildingAttachmentPeriods(env.db, C, env.buildingId))[0]);
    const second = (await attach(env, { effectiveFrom: d("2026-05-01"), sellMode: "WHOLE", capacity: "AGENT", costMinor: null })).attachment;
    expect(second.id).not.toBe(first.id);
    const periods = await listSalesBuildingAttachmentPeriods(env.db, C, env.buildingId);
    expect(periods.map((p) => [p.id, day(p.effectiveFrom), day(p.effectiveTo)])).toEqual([
      [first.id, "2026-01-01", "2026-04-01"],
      [second.id, "2026-05-01", null],
    ]);
    expect(JSON.stringify(periods[0])).toBe(firstAfterEnd);
    // Each unit has its first item closed and a new one open.
    expect(env.fake.all("salesInventoryItem")).toHaveLength(6);
    expect(openItems(env)).toHaveLength(3);
  });

  it("refuses an end with the building not in sales", async () => {
    const env = setup();
    expect((await refusal(end(env))).code).toBe("NOT_ATTACHED");
  });
});

describe("readSalesBuildingPeriods: the contract's period shape", () => {
  it("counts the units, the closed deals in each period and their agreed prices", async () => {
    const env = setup();
    const first = (await attach(env, { unitIds: [env.u101, env.u102], askingPriceMinor: 800_000_00, offerTerms: "Cash", description: "Two flats", viewingArrangements: "By appointment" })).attachment;
    // 101 is sold on 10 February: the sale handover closes its item that day.
    const listing101 = env.fake.seed("listing", { companyId: C, unitId: env.u101, salesInventoryItemId: "i0000000000000000000000a", state: "SOLD", askingPriceMinor: 1, currency: "USD", stateChangedAt: d("2026-02-10") });
    env.fake.seed("deal", { companyId: C, unitId: env.u101, listingId: listing101.id, buyerPersonId: "b0000000000000000000000a", state: "CLOSED", offerPriceMinor: 1, agreedPriceMinor: 150_000_00, currency: "USD", depositMinor: 0, stateChangedAt: d("2026-02-10"), version: 3 });
    await env.run((tx) => detachInventoryItem(tx, { companyId: C, unitId: env.u101, effectiveTo: d("2026-02-10") }));
    await env.run((tx) => endSalesBuilding(tx, { companyId: C, buildingId: env.buildingId, effectiveTo: d("2026-04-01") }));
    const second = (await attach(env, { effectiveFrom: d("2026-05-01"), sellMode: "WHOLE", capacity: "AGENT", costMinor: null })).attachment;
    // 102 is sold on 5 June, in the second period; a WITHDRAWN deal and a deal of another unit's building do not count.
    const listing102 = env.fake.seed("listing", { companyId: C, unitId: env.u102, salesInventoryItemId: "i0000000000000000000000b", state: "SOLD", askingPriceMinor: 1, currency: "USD", stateChangedAt: d("2026-06-05") });
    env.fake.seed("deal", { companyId: C, unitId: env.u102, listingId: listing102.id, buyerPersonId: "b0000000000000000000000a", state: "CLOSED", offerPriceMinor: 1, agreedPriceMinor: 90_000_00, currency: "USD", depositMinor: 0, stateChangedAt: d("2026-06-05"), version: 3 });
    env.fake.seed("deal", { companyId: C, unitId: env.u103, listingId: listing102.id, buyerPersonId: "b0000000000000000000000a", state: "WITHDRAWN", offerPriceMinor: 1, agreedPriceMinor: 70_000_00, currency: "USD", depositMinor: 0, stateChangedAt: d("2026-06-06"), version: 1 });
    env.fake.seed("deal", { companyId: C, unitId: env.foreign, listingId: listing102.id, buyerPersonId: "b0000000000000000000000a", state: "CLOSED", offerPriceMinor: 1, agreedPriceMinor: 60_000_00, currency: "USD", depositMinor: 0, stateChangedAt: d("2026-06-07"), version: 3 });

    const periods = await readSalesBuildingPeriods(env.db, C, env.buildingId);
    expect(periods).toHaveLength(2);
    expect(periods[0]).toEqual({
      id: first.id,
      effectiveFrom: "2026-01-01T00:00:00.000Z",
      effectiveTo: "2026-04-01T00:00:00.000Z",
      sellMode: "UNIT_BY_UNIT",
      capacity: "PRINCIPAL",
      costMinor: 500_000_00,
      askingPriceMinor: 800_000_00,
      currency: "USD",
      offerTerms: "Cash",
      description: "Two flats",
      viewingArrangements: "By appointment",
      unitCount: 2,
      soldCount: 1,
      soldTotalMinor: 150_000_00,
      // The seller is part of the shape since 18 November 2026 (section 10.4: record them, SHOW them),
      // and RECORDED says somebody was asked - so a query for the rows nobody was asked about skips it.
      ownerPersonId: SELLER,
      ownerName: "Hodan Yusuf",
      ownerIsCompanySelf: false,
      ownerOrigin: "RECORDED",
    });
    expect(periods[1]).toEqual({
      id: second.id,
      effectiveFrom: "2026-05-01T00:00:00.000Z",
      effectiveTo: null,
      sellMode: "WHOLE",
      capacity: "AGENT",
      costMinor: null,
      askingPriceMinor: null,
      currency: "USD",
      offerTerms: null,
      description: null,
      viewingArrangements: null,
      unitCount: 3,
      soldCount: 1,
      soldTotalMinor: 90_000_00,
          // The seller is part of the shape since 18 November 2026 (section 10.4: record them, SHOW them),
      // and RECORDED says somebody was asked - so a query for the rows nobody was asked about skips it.
      ownerPersonId: SELLER,
      ownerName: "Hodan Yusuf",
      ownerIsCompanySelf: false,
      ownerOrigin: "RECORDED",
});
  });

  it("is empty for a building never in sales", async () => {
    const env = setup();
    expect(await readSalesBuildingPeriods(env.db, C, env.buildingId)).toEqual([]);
  });
});
