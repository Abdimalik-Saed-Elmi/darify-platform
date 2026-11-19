import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE BUILDINGS EXPORT (item Z, ticket 02).
 *
 * The claim under test is "the export shows what the screen shows", and the two ways that claim dies
 * are covered here: a filter that behaves differently from the list's, and an address column read
 * from the stale mirror instead of the Address record.
 */
const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  /** Every `building.findMany` argument the code under test passed, newest last. */
  buildingReads: [] as Record<string, unknown>[],
}));
/*
 * The reads are recorded AT THE MOCK BOUNDARY, which is the one object the code under test is
 * guaranteed to reach. `asGlobalClient` is a getter that builds a fresh client, so a `vi.spyOn` here
 * patches a throwaway and reports nothing - a mistake this project has already paid for once.
 */
vi.mock("@/lib/prisma", () => ({
  default: new Proxy(
    {},
    {
      get: (_t, p) => {
        const client = h.db.asGlobalClient as unknown as Record<string | symbol, unknown>;
        if (p !== "building") return client[p];
        const building = client.building as { findMany: (...a: unknown[]) => unknown };
        return new Proxy(building, {
          get: (target, key) =>
            key === "findMany"
              ? (...args: unknown[]) => {
                  h.buildingReads.push((args[0] ?? {}) as Record<string, unknown>);
                  return building.findMany(...args);
                }
              : (target as unknown as Record<string | symbol, unknown>)[key],
        });
      },
    },
  ),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { parsePrismaSchema } from "@/architecture/prisma-schema";
import { exportHeaders, templateHeaders } from "@/kernel/excel/sheet-declaration";
import { BUILDING_SHEET } from "./building.sheet";
import {
  buildingExportWhere,
  columnsWithoutAValue,
  EXPORT_ROW_CAP,
  ExportTooLargeError,
  parseBuildingExportQuery,
  readBuildingExportRows,
} from "./building.rows";

const C = "665f0000000000000000c001";
const OTHER = "665f0000000000000000c002";

const headerIndex = (header: string) => exportHeaders(BUILDING_SHEET).indexOf(header);

function seedBuilding(fields: Record<string, unknown>) {
  h.db.seed("building", {
    companyId: C,
    isDeleted: false,
    isActive: true,
    isHeadOffice: false,
    amenities: [],
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    ...fields,
  });
}

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.buildingReads = [];
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", isActive: true });
  h.db.seed("company", { id: OTHER, name: "Other", currency: "USD", isActive: true });
});

describe("every declared column can be read", () => {
  it("PLANTED: a column added to the declaration with no way to read it fails here, not in the file", () => {
    /*
     * The failure this exists for is silent: a column is added to the declaration, the header appears
     * in the export, and every cell under it is blank. Nobody notices until somebody reconciles.
     *
     * The field names come from `prisma/schema.prisma` itself, which is the only source that cannot
     * be stale: not a list kept by hand beside the declaration, and not one sample record - the
     * in-memory client holds only the keys a test seeded, so a record would report columns
     * unreadable that read perfectly well in production.
     */
    const schema = parsePrismaSchema(
      fs.readFileSync(path.resolve(__dirname, "..", "..", "..", "..", "prisma", "schema.prisma"), "utf8"),
    );
    // Named `model`, and with no `!`: src/architecture/unit-building-assertion.test.ts bans
    // `building!` anywhere under src, tests included, because a Unit may have no Building (ADR-028).
    // This one is a schema model rather than a Unit's Building, but the rule is deliberately a blunt
    // text rule and renaming a local is cheaper than carving an exception into a guard.
    const model = schema.models.get("Building");
    expect(model, "the Building model should be in the schema").toBeDefined();
    if (!model) return;

    expect(
      columnsWithoutAValue(model.fields.map((f) => f.name)),
      "declared columns that are neither a Building field nor a listed exception",
    ).toEqual([]);
  });

  it("the export's columns are the template's, plus the ones a sheet may not set", () => {
    const template = templateHeaders(BUILDING_SHEET);
    const exported = exportHeaders(BUILDING_SHEET);
    for (const header of template) expect(exported).toContain(header);
    expect(exported.filter((x) => !template.includes(x))).toEqual(["Status", "Units"]);
  });
});

describe("the rows are the rows the screen would show", () => {
  it("one row per building, in the declaration's column order, newest first", async () => {
    seedBuilding({ id: "b1", name: "Baraka", city: "Mogadishu", floors: 4, createdAt: new Date("2026-02-01T00:00:00.000Z") });
    seedBuilding({ id: "b2", name: "Hodan Towers", city: "Hargeisa", floors: 9, createdAt: new Date("2026-03-01T00:00:00.000Z") });

    const rows = await readBuildingExportRows(C);

    expect(rows[0]).toEqual(exportHeaders(BUILDING_SHEET));
    expect(rows.slice(1).map((r) => r[headerIndex("Building name")])).toEqual(["Hodan Towers", "Baraka"]);
    expect(rows[1][headerIndex("Floors")]).toBe(9);
    expect(rows[2][headerIndex("City")]).toBe("Mogadishu");
  });

  it("another company's buildings are not in it, and nor are deleted ones", async () => {
    seedBuilding({ id: "b1", name: "Mine" });
    seedBuilding({ id: "b2", name: "Deleted", isDeleted: true });
    h.db.seed("building", { id: "b3", companyId: OTHER, name: "Theirs", isDeleted: false, isActive: true, amenities: [] });

    const rows = await readBuildingExportRows(C);
    expect(rows.slice(1).map((r) => r[headerIndex("Building name")])).toEqual(["Mine"]);
  });

  it("an empty cell stays empty rather than becoming the word null", async () => {
    seedBuilding({ id: "b1", name: "Baraka", code: null, city: "", yearBuilt: null });
    const rows = await readBuildingExportRows(C);
    expect(rows[1][headerIndex("Code")]).toBeNull();
    expect(rows[1][headerIndex("City")]).toBeNull();
    expect(rows[1][headerIndex("Year built")]).toBeNull();
  });

  it("Status and Units are the screen's, not the sheet's", async () => {
    seedBuilding({ id: "b1", name: "Baraka", totalUnits: 20 });
    seedBuilding({ id: "b2", name: "Closed", isActive: false, createdAt: new Date("2025-01-01T00:00:00.000Z") });
    h.db.seed("unit", { id: "u1", companyId: C, buildingId: "b1", unitNumber: "1", isDeleted: false });
    h.db.seed("unit", { id: "u2", companyId: C, buildingId: "b1", unitNumber: "2", isDeleted: false });
    h.db.seed("unit", { id: "u3", companyId: C, buildingId: "b1", unitNumber: "3", isDeleted: true });

    const rows = await readBuildingExportRows(C);
    const baraka = rows.find((r) => r[headerIndex("Building name")] === "Baraka")!;
    const closed = rows.find((r) => r[headerIndex("Building name")] === "Closed")!;

    expect(baraka[headerIndex("Status")]).toBe("Active");
    expect(closed[headerIndex("Status")]).toBe("Inactive");
    // Two live units, and the deleted one is not one of them. Total units says 20 because somebody
    // typed 20; Units says 2 because that is what exists. The two columns are not the same question.
    expect(baraka[headerIndex("Units")]).toBe(2);
    expect(baraka[headerIndex("Total units")]).toBe(20);
    expect(closed[headerIndex("Units")]).toBe(0);
  });

  it("PLANTED: an address column comes from the Address record, not the stale mirror", async () => {
    /*
     * ADR-029 moved the address to its own record and left the old Building columns as an ADR-018
     * mirror. `addressId` is hidden by default, so a read that forgets to ask for it gets no rebuild
     * at all - and the export then ships the mirror, which is the half that goes stale. This case
     * reddens if that `omit` is ever dropped from the query.
     */
    h.db.seed("address", {
      id: "a1",
      companyId: C,
      // The Address record's own names (BUILDING_ADDRESS_FIELDS): `street`, not `streetAddress`.
      street: "Maka Al Mukarama Road",
      city: "Mogadishu",
      isDeleted: false,
    });
    seedBuilding({
      id: "b1",
      name: "Baraka",
      addressId: "a1",
      streetAddress: "WHAT THE MIRROR STILL SAYS",
      city: "WRONG TOWN",
    });

    const rows = await readBuildingExportRows(C);
    expect(rows[1][headerIndex("City")]).toBe("Mogadishu");
    expect(rows[1][headerIndex("Street address")]).toBe("Maka Al Mukarama Road");
  });

  it("PLANTED: the read asks for addressId, without which the rebuild above it does nothing", async () => {
    /*
     * WHY THIS CASE EXISTS, AND WHY THE ONE ABOVE IS NOT ENOUGH. `addressId` is hidden by default on
     * the real client (FROZEN_RESPONSE_OMIT, ADR-018 part 1), so a read that does not pass this omit
     * gets no addressId, `rebuildBuildingAddressFields` finds nothing to rebuild, and the export
     * ships the stale mirror. The in-memory client does NOT hide it, so the value test above stays
     * green when the omit is deleted - which is exactly what a planted deletion proved.
     *
     * So the QUERY is asserted, not only its answer. A structural assertion is the honest tool when
     * the fake cannot reproduce the behaviour that makes the real thing wrong.
     */
    seedBuilding({ id: "b1", name: "Baraka" });
    await readBuildingExportRows(C);

    const read = h.buildingReads.at(-1);
    expect(read, "the export must read buildings through the mocked client").toBeDefined();
    expect(read?.omit, "without omit addressId the address rebuild is a no-op on the real client").toEqual({
      addressId: false,
    });
  });
});

describe("the filter is the list screen's filter", () => {
  it("search, kind and status narrow it the way the list narrows it", async () => {
    seedBuilding({ id: "b1", name: "Baraka Apartments", city: "Mogadishu", buildingKind: "RESIDENTIAL" });
    seedBuilding({ id: "b2", name: "Suuqa Bakaaraha Shops", city: "Mogadishu", buildingKind: "COMMERCIAL" });
    seedBuilding({ id: "b3", name: "Old Block", city: "Hargeisa", buildingKind: "RESIDENTIAL", isActive: false });

    const names = async (f: Parameters<typeof readBuildingExportRows>[1]) =>
      (await readBuildingExportRows(C, f)).slice(1).map((r) => r[headerIndex("Building name")]);

    expect(await names({ buildingKind: "COMMERCIAL" })).toEqual(["Suuqa Bakaaraha Shops"]);
    expect(await names({ isActive: false })).toEqual(["Old Block"]);
    expect((await names({ search: "baraka" })).length).toBeGreaterThan(0);
  });

  it("PLANTED: units the list screen leaves out of a manager's count are left out here too", async () => {
    /*
     * This parameter existed with no caller until a review pointed out the route could fill it, so
     * the case that would have caught that is here: the count must CHANGE when ids are excluded,
     * which a dead parameter cannot do.
     */
    seedBuilding({ id: "b1", name: "Baraka" });
    h.db.seed("unit", { id: "u1", companyId: C, buildingId: "b1", unitNumber: "1", isDeleted: false });
    h.db.seed("unit", { id: "u2", companyId: C, buildingId: "b1", unitNumber: "2", isDeleted: false });

    const all = await readBuildingExportRows(C);
    expect(all[1][headerIndex("Units")]).toBe(2);

    const narrowed = await readBuildingExportRows(C, { excludeUnitIds: ["u2"] });
    expect(narrowed[1][headerIndex("Units")], "the excluded unit is not counted").toBe(1);
  });

  it("a building manager sees only their own buildings", async () => {
    seedBuilding({ id: "b1", name: "Theirs" });
    seedBuilding({ id: "b2", name: "Not theirs" });
    const rows = await readBuildingExportRows(C, { onlyIds: ["b1"] });
    expect(rows.slice(1).map((r) => r[headerIndex("Building name")])).toEqual(["Theirs"]);
  });

  it("the where it builds is the one the list endpoint builds, company and deletion included", () => {
    expect(buildingExportWhere(C, {})).toEqual({ companyId: C, isDeleted: false });
    expect(buildingExportWhere(C, { onlyIds: ["b1", "b2"] })).toEqual({
      companyId: C,
      isDeleted: false,
      id: { in: ["b1", "b2"] },
    });
  });

  it("page and limit are accepted and ignored, because an export is the whole filtered set", () => {
    const parsed = parseBuildingExportQuery({ page: "3", limit: "10", search: " baraka " });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.filters).toEqual({ search: "baraka" });
  });

  it("a filter the list would refuse is refused here too, in the same words", () => {
    const parsed = parseBuildingExportQuery({ buildingKind: "CASTLE" });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(Object.keys(parsed.errors)).toContain("buildingKind");
  });
});

describe("the cap is refused out loud", () => {
  it("PLANTED: an export over the cap throws rather than quietly stopping at the cap", async () => {
    /*
     * A file that silently holds the first ten of eleven buildings is worse than no file at all,
     * because somebody will reconcile against it and the missing one will look like a building that
     * does not exist.
     *
     * The count is REAL: eleven buildings are seeded and the cap is lowered to ten. Mocking `count`
     * would have patched a throwaway client and proved nothing.
     */
    for (let i = 0; i < 11; i += 1) seedBuilding({ id: `b${i}`, name: `Block ${i}` });

    await expect(readBuildingExportRows(C, {}, 10)).rejects.toThrow(ExportTooLargeError);
    await expect(readBuildingExportRows(C, {}, 10)).rejects.toThrow(/would hold 11 rows, and the limit is 10/);
  });

  it("exactly at the cap it answers, so the boundary is not off by one", async () => {
    for (let i = 0; i < 10; i += 1) seedBuilding({ id: `b${i}`, name: `Block ${i}` });
    const rows = await readBuildingExportRows(C, {}, 10);
    expect(rows).toHaveLength(11); // ten buildings and the header row
  });

  it("the cap it uses by default is the declared one", async () => {
    seedBuilding({ id: "b1", name: "Baraka" });
    expect(EXPORT_ROW_CAP).toBe(10_000);
    await expect(readBuildingExportRows(C)).resolves.toHaveLength(2);
  });
});
