import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import type { BackfillClient } from "../property/property-backfill";
import { addressProblems, backfillBuildingAddresses, checkBuildingAddresses, rollbackBuildingAddresses } from "./address-backfill";
import { createBuildingAddressTx, syncBuildingAddress } from "./address.service";
import { BUILDING_ADDRESS_FIELDS, LEGACY_BUILDING_ADDRESS_KEYS } from "./address";
import { rebuildBuildingAddressFields } from "./building-address-compat";

const C = "c1";
const T0 = new Date("2025-01-05T10:00:00Z");
const HODAN = {
  location: "Hodan, Mogadishu",
  address: "Maka Al-Mukarama Road, Hodan",
  streetAddress: "Maka Al-Mukarama Road",
  city: "Mogadishu",
  state: "Banadir",
  postalCode: null,
  country: "Somalia",
};

function setup() {
  const db = new FakePrisma({ schema: true });
  const client = db.asGlobalClient as unknown as BackfillClient;
  const hodan = db.seed("building", { companyId: C, name: "Hodan Towers", ...HODAN, updatedAt: T0 });
  // Same address as Hodan: still gets its own Address (no sharing across Buildings).
  const twin = db.seed("building", { companyId: C, name: "Hodan Annex", ...HODAN, updatedAt: T0 });
  // Fields never written (missing in the document), and soft-deleted.
  const bare = db.seed("building", { companyId: C, name: "Old Block", isDeleted: true, updatedAt: T0 });
  return { db, client, hodan, twin, bare };
}

const buildingById = (db: FakePrisma, ref: { id: unknown }) => db.all("building").find((b) => b.id === ref.id)!;
const addressOf = (db: FakePrisma, ref: { id: unknown }) => db.all("address").find((a) => a.id === buildingById(db, ref).addressId)!;

describe("backfillBuildingAddresses", () => {
  it("copies every Building's address fields into its own Address, deleted Buildings included", async () => {
    const { db, client, hodan, twin, bare } = setup();
    const report = await backfillBuildingAddresses(client);
    expect(report.addressesCreated).toEqual({ live: 2, deleted: 1 });
    expect(report.buildingsWithEmptyAddress).toEqual({ live: 0, deleted: 1 });
    expect(addressOf(db, hodan)).toMatchObject({
      companyId: C,
      isDeleted: false,
      locality: "Hodan, Mogadishu",
      line: "Maka Al-Mukarama Road, Hodan",
      street: "Maka Al-Mukarama Road",
      city: "Mogadishu",
      state: "Banadir",
      postalCode: null,
      country: "Somalia",
    });
    expect(addressOf(db, twin).id).not.toBe(addressOf(db, hodan).id);
    expect(addressOf(db, bare)).toMatchObject({ isDeleted: true, locality: null, line: null, city: null });
    expect(addressProblems(await checkBuildingAddresses(db.direct))).toEqual([]);
  });

  it("keeps each Building's updatedAt, and a second run changes nothing", async () => {
    const { db, client } = setup();
    await backfillBuildingAddresses(client);
    for (const b of db.all("building")) expect(b.updatedAt).toEqual(T0);
    const before = JSON.stringify([db.all("address"), db.all("building")]);
    const again = await backfillBuildingAddresses(client);
    expect(again.addressesCreated).toEqual({ live: 0, deleted: 0 });
    expect(again.buildingsAlreadyLinked).toEqual({ live: 2, deleted: 1 });
    expect(JSON.stringify([db.all("address"), db.all("building")])).toBe(before);
  });

  it("dry run counts and writes nothing", async () => {
    const { db, client } = setup();
    const before = JSON.stringify(db.all("building"));
    const report = await backfillBuildingAddresses(client, { dryRun: true });
    expect(report.addressesCreated).toEqual({ live: 2, deleted: 1 });
    expect(db.all("address")).toHaveLength(0);
    expect(JSON.stringify(db.all("building"))).toBe(before);
  });
});

describe("checkBuildingAddresses (the equality check)", () => {
  it("finds each old field that differs from its Address, per field, with examples", async () => {
    const { db, client, hodan } = setup();
    await backfillBuildingAddresses(client);
    buildingById(db, hodan).city = "Hargeisa";
    addressOf(db, hodan).postalCode = "00252";
    const check = await checkBuildingAddresses(db.direct);
    expect(check.buildingsWhoseAddressDiffers).toEqual({ live: 1, deleted: 0 });
    expect(check.fieldMismatches).toEqual({ city: 1, postalCode: 1 });
    expect(check.examples).toEqual([`${hodan.id}.city`, `${hodan.id}.postalCode`]);
    expect(addressProblems(check)).toContain("Building.city differs from its Address on 1 Building(s)");
  });

  it("reports unlinked Buildings, missing, orphaned and shared Addresses, and a wrong flag", async () => {
    const { db, client, hodan, twin, bare } = setup();
    await backfillBuildingAddresses(client);
    buildingById(db, bare).addressId = null;
    buildingById(db, twin).addressId = buildingById(db, hodan).addressId;
    addressOf(db, hodan).isDeleted = true;
    const check = await checkBuildingAddresses(db.direct);
    expect(check.buildingsWithoutAddress).toEqual({ live: 0, deleted: 1 });
    expect(check.addressesSharedByBuildings).toEqual({ live: 0, deleted: 1 });
    expect(check.addressesWithoutBuilding).toEqual({ live: 1, deleted: 1 });
    expect(check.addressesWithWrongDeletedFlag).toEqual({ live: 2, deleted: 0 });
    buildingById(db, hodan).addressId = "gone";
    expect((await checkBuildingAddresses(db.direct)).buildingsWithMissingAddress).toEqual({ live: 1, deleted: 0 });
  });
});

describe("rollbackBuildingAddresses", () => {
  it("leaves every Building exactly as before the step and no Address", async () => {
    const { db, client } = setup();
    const before = JSON.stringify(db.all("building"));
    await backfillBuildingAddresses(client);
    const report = await rollbackBuildingAddresses(db.direct);
    expect(report.buildingsUnlinked).toEqual({ live: 2, deleted: 1 });
    expect(report.addressesDeleted).toEqual({ live: 2, deleted: 1 });
    expect(db.all("address")).toHaveLength(0);
    expect(JSON.stringify(db.all("building"))).toBe(before);
  });
});

describe("the write path", () => {
  it("createBuildingAddressTx copies the values written to the old fields", async () => {
    const { db } = setup();
    const id = await createBuildingAddressTx(db.direct, { companyId: C, ...HODAN, city: undefined });
    expect(db.all("address").find((a) => a.id === id)).toMatchObject({ locality: "Hodan, Mogadishu", city: null, country: "Somalia" });
  });

  it("syncBuildingAddress makes the Address equal to an edited Building, and links one if missing", async () => {
    const { db, client, hodan, bare } = setup();
    await backfillBuildingAddresses(client);
    const b = buildingById(db, hodan);
    b.city = "Hargeisa";
    b.address = null;
    await syncBuildingAddress(client, hodan.id as string);
    expect(addressOf(db, hodan)).toMatchObject({ city: "Hargeisa", line: null });
    buildingById(db, bare).addressId = null;
    db.all("address").splice(db.all("address").findIndex((a) => a.isDeleted), 1);
    await syncBuildingAddress(client, bare.id as string);
    expect(buildingById(db, bare).updatedAt).toEqual(T0);
    expect(addressProblems(await checkBuildingAddresses(db.direct))).toEqual([]);
  });

  it("syncBuildingAddress carries a soft delete to the Address and does not rewrite an equal one", async () => {
    const { db, client, hodan } = setup();
    await backfillBuildingAddresses(client);
    const stamp = addressOf(db, hodan).updatedAt;
    await syncBuildingAddress(client, hodan.id as string);
    expect(addressOf(db, hodan).updatedAt).toEqual(stamp);
    buildingById(db, hodan).isDeleted = true;
    await syncBuildingAddress(client, hodan.id as string);
    expect(addressOf(db, hodan).isDeleted).toBe(true);
  });
});

describe("rebuildBuildingAddressFields (the ADR-018 shim)", () => {
  it("answers from the Address, not the old fields, and keeps the response's keys", async () => {
    const { db, client, hodan } = setup();
    await backfillBuildingAddresses(client);
    buildingById(db, hodan).city = "stale old value";
    const row = { id: hodan.id, name: "Hodan Towers", address: "stale", city: "stale", addressId: buildingById(db, hodan).addressId };
    await rebuildBuildingAddressFields(db.direct, [row]);
    expect(row).toEqual({ id: hodan.id, name: "Hodan Towers", address: "Maka Al-Mukarama Road, Hodan", city: "Mogadishu" });
  });

  it("rebuilds all seven fields of a whole record from the Address", async () => {
    const { db, client, hodan } = setup();
    await backfillBuildingAddresses(client);
    const row: Record<string, unknown> = { id: hodan.id, addressId: buildingById(db, hodan).addressId };
    for (const k of LEGACY_BUILDING_ADDRESS_KEYS) row[k] = "x";
    await rebuildBuildingAddressFields(db.direct, [row]);
    const a = addressOf(db, hodan);
    for (const k of LEGACY_BUILDING_ADDRESS_KEYS) expect(row[k]).toBe(a[BUILDING_ADDRESS_FIELDS[k]] ?? null);
    expect("addressId" in row).toBe(false);
  });

  it("keeps the old values of a Building with no Address yet, and skips null entries", async () => {
    const { db } = setup();
    const row = { id: "b9", address: "as read", addressId: null };
    await rebuildBuildingAddressFields(db.direct, [row, null, undefined]);
    expect(row).toEqual({ id: "b9", address: "as read" });
  });
});
