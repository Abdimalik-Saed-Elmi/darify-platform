import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import {
  backfillProperties,
  checkPropertyLinks,
  propertyLinkProblems,
  rollbackProperties,
  type BackfillClient,
} from "./property-backfill";
import { ensureBuildingProperty, syncBuildingPropertyDeletedFlag } from "./property.service";

const C = "c1";
const T0 = new Date("2025-01-05T10:00:00Z");

function setup() {
  const db = new FakePrisma({ schema: true });
  const client = db.asGlobalClient as unknown as BackfillClient;
  const hodan = db.seed("building", { companyId: C, name: "Hodan Towers", updatedAt: T0 });
  const bakara = db.seed("building", { companyId: C, name: "Bakara Plaza", updatedAt: T0 });
  const closed = db.seed("building", { companyId: C, name: "Old Block", isDeleted: true, updatedAt: T0 });
  const unit = (building: { id: unknown }, unitNumber: string, isDeleted = false) =>
    db.seed("unit", { companyId: C, buildingId: building.id, unitNumber, floorNumber: 1, isDeleted, updatedAt: T0 });
  unit(hodan, "101");
  unit(hodan, "102");
  unit(hodan, "103", true);
  unit(bakara, "G01");
  unit(closed, "1", true);
  return { db, client, hodan, bakara, closed };
}

describe("backfillProperties", () => {
  it("gives every Building one Property and every Unit its Building's Property, deleted rows included", async () => {
    const { db, client, hodan, closed } = setup();
    const report = await backfillProperties(client);

    expect(report.propertiesCreated).toEqual({ live: 2, deleted: 1 });
    expect(report.unitsLinked).toEqual({ live: 3, deleted: 2 });
    const properties = db.all("property");
    expect(properties).toHaveLength(3);
    const buildings = db.all("building");
    expect(new Set(buildings.map((b) => b.propertyId)).size).toBe(3);
    for (const u of db.all("unit")) {
      const b = buildings.find((x) => x.id === u.buildingId)!;
      expect(u.propertyId).toBe(b.propertyId);
    }
    const hodanProperty = properties.find((p) => p.id === db.all("building").find((b) => b.id === hodan.id)!.propertyId)!;
    expect(hodanProperty).toMatchObject({ companyId: C, name: "Hodan Towers", isDeleted: false });
    const closedProperty = properties.find((p) => p.id === db.all("building").find((b) => b.id === closed.id)!.propertyId)!;
    expect(closedProperty.isDeleted).toBe(true);
    expect(propertyLinkProblems(await checkPropertyLinks(db.direct))).toEqual([]);
  });

  it("keeps each Building's and Unit's updatedAt: linking is not an edit", async () => {
    const { db, client } = setup();
    await backfillProperties(client);
    for (const row of [...db.all("building"), ...db.all("unit")]) expect(row.updatedAt).toEqual(T0);
  });

  it("is idempotent: a second run creates and changes nothing", async () => {
    const { db, client } = setup();
    await backfillProperties(client);
    const before = JSON.stringify([db.all("property"), db.all("building"), db.all("unit")]);
    const again = await backfillProperties(client);
    expect(again.propertiesCreated).toEqual({ live: 0, deleted: 0 });
    expect(again.unitsLinked).toEqual({ live: 0, deleted: 0 });
    expect(again.buildingsAlreadyLinked).toEqual({ live: 2, deleted: 1 });
    expect(again.unitsAlreadyLinked).toEqual({ live: 3, deleted: 2 });
    expect(JSON.stringify([db.all("property"), db.all("building"), db.all("unit")])).toBe(before);
  });

  it("dry run counts what it would do and writes nothing", async () => {
    const { db, client } = setup();
    const before = JSON.stringify([db.all("building"), db.all("unit")]);
    const report = await backfillProperties(client, { dryRun: true });
    expect(report.propertiesCreated).toEqual({ live: 2, deleted: 1 });
    expect(report.unitsLinked).toEqual({ live: 3, deleted: 2 });
    expect(db.all("property")).toHaveLength(0);
    expect(JSON.stringify([db.all("building"), db.all("unit")])).toBe(before);
  });

  it("leaves a Unit with no Building, or a missing one, unlinked and reports it", async () => {
    const { db, client } = setup();
    db.seed("unit", { companyId: C, buildingId: null, unitNumber: "P1", floorNumber: 0, updatedAt: T0 });
    db.seed("unit", { companyId: C, buildingId: "gone", unitNumber: "X1", floorNumber: 0, isDeleted: true, updatedAt: T0 });
    await backfillProperties(client);
    const check = await checkPropertyLinks(db.direct);
    expect(check.unitsWithoutBuilding).toEqual({ live: 1, deleted: 0 });
    expect(check.unitsWithMissingBuilding).toEqual({ live: 0, deleted: 1 });
    expect(check.unitsWithoutProperty).toEqual({ live: 1, deleted: 1 });
    expect(propertyLinkProblems(check)).toEqual([
      "unitsWithoutBuilding: 1 live, 0 deleted",
      "unitsWithMissingBuilding: 0 live, 1 deleted",
      "unitsWithoutProperty: 1 live, 1 deleted",
    ]);
  });

  it("the check catches a Unit on another Property and a Property whose flag differs", async () => {
    const { db, client } = setup();
    await backfillProperties(client);
    const [u] = db.all("unit");
    u.propertyId = db.all("property")[1].id;
    db.all("property")[0].isDeleted = true;
    const problems = propertyLinkProblems(await checkPropertyLinks(db.direct));
    expect(problems).toContain("unitsOnOtherProperty: 1 live, 0 deleted");
    expect(problems).toContain("propertiesWithWrongDeletedFlag: 1 live, 0 deleted");
  });
});

describe("rollbackProperties", () => {
  it("removes the links and the Properties, leaving each record as it was before the step", async () => {
    const { db, client } = setup();
    const before = JSON.stringify([db.all("building"), db.all("unit")]);
    await backfillProperties(client);
    const report = await rollbackProperties(db.direct);
    expect(report.unitsUnlinked).toEqual({ live: 3, deleted: 2 });
    expect(report.buildingsUnlinked).toEqual({ live: 2, deleted: 1 });
    expect(report.propertiesDeleted).toEqual({ live: 2, deleted: 1 });
    expect(db.all("property")).toHaveLength(0);
    for (const row of [...db.all("building"), ...db.all("unit")]) expect("propertyId" in row).toBe(false);
    expect(JSON.stringify([db.all("building"), db.all("unit")])).toBe(before);
  });

  it("dry run writes nothing", async () => {
    const { db, client } = setup();
    await backfillProperties(client);
    const before = JSON.stringify([db.all("property"), db.all("building"), db.all("unit")]);
    const report = await rollbackProperties(db.direct, { dryRun: true });
    expect(report.propertiesDeleted).toEqual({ live: 2, deleted: 1 });
    expect(JSON.stringify([db.all("property"), db.all("building"), db.all("unit")])).toBe(before);
  });
});

describe("ensureBuildingProperty", () => {
  it("creates and links a Property for a Building that has none, once", async () => {
    const { db, client, bakara } = setup();
    const id = await ensureBuildingProperty(client, bakara.id as string);
    expect(id).toBeTruthy();
    expect(await ensureBuildingProperty(client, bakara.id as string)).toBe(id);
    expect(db.all("property")).toHaveLength(1);
    expect(db.all("building").find((b) => b.id === bakara.id)).toMatchObject({ propertyId: id, updatedAt: T0 });
  });

  it("returns null for a Building that does not exist", async () => {
    const { client } = setup();
    expect(await ensureBuildingProperty(client, "nope")).toBeNull();
  });

  it("returns the backfilled Property without creating another", async () => {
    const { db, client, hodan } = setup();
    await backfillProperties(client);
    const linked = db.all("building").find((b) => b.id === hodan.id)!.propertyId;
    expect(await ensureBuildingProperty(client, hodan.id as string)).toBe(linked);
    expect(db.all("property")).toHaveLength(3);
  });
});

describe("syncBuildingPropertyDeletedFlag", () => {
  it("carries a Building's soft delete to its Property (ADR-030)", async () => {
    const { db, client, hodan } = setup();
    await backfillProperties(client);
    const b = db.all("building").find((x) => x.id === hodan.id)!;
    b.isDeleted = true;
    await syncBuildingPropertyDeletedFlag(db.direct, hodan.id as string);
    expect(db.all("property").find((p) => p.id === b.propertyId)!.isDeleted).toBe(true);
    expect(propertyLinkProblems(await checkPropertyLinks(db.direct))).toEqual([]);
  });
});
