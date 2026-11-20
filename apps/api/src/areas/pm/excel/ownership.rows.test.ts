import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE UNIT OWNERS EXPORT (item Z, ticket 06).
 *
 * The file is a list of UNITS, and the row that matters most is the one with nobody against it:
 * that is the row somebody types an email into and uploads back. So the first thing proved here is
 * that an unowned unit appears at all.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { parsePrismaSchema } from "@/architecture/prisma-schema";
import { exportHeaders, importColumns, templateHeaders } from "@/kernel/excel/sheet-declaration";
import { OWNERSHIP_SOURCE } from "./ownership.registration";
import { OWNERSHIP_SHEET } from "./ownership.sheet";
import {
  OWNERSHIP_EXPORT_READS,
  OWNERSHIP_EXPORT_ROW_CAP,
  ownershipColumnsWithoutAValue,
  OwnershipExportTooLargeError,
  parseOwnershipExportQuery,
  readOwnershipExportRows,
} from "./ownership.rows";

const C = "665f0000000000000000c001";
const OTHER = "665f0000000000000000c002";
const at = (header: string) => exportHeaders(OWNERSHIP_SHEET).indexOf(header);
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const seedOwner = (id: string, email: string, name: string, phone: string | null = "+252615000111") =>
  h.db.seed("user", { id, companyId: C, name, email, phone, role: "PROPERTY_OWNER", isDeleted: false, isActive: true });

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", isActive: true });
  h.db.seed("company", { id: OTHER, name: "Other", currency: "USD", isActive: true });
  h.db.seed("building", { id: "b1", companyId: C, name: "Baraka Apartments", floors: 4, isDeleted: false, isActive: true, amenities: [] });
  h.db.seed("unit", { id: "u1", companyId: C, buildingId: "b1", unitNumber: "A-101", floorNumber: 1, isDeleted: false });
  h.db.seed("unit", { id: "u2", companyId: C, buildingId: "b1", unitNumber: "A-102", floorNumber: 1, isDeleted: false });
});

describe("the columns, against the schema rather than against a comment", () => {
  it("PLANTED: every field this file reads is a field of the model it reads it from", async () => {
    /*
     * Every column on this sheet is composed from three records - the Unit, its Ownership, the
     * owner's login - so there is no "is it a field of the model" check to be had for free the way
     * the units and tenants exports have one. The names come from prisma/schema.prisma, the one
     * source that cannot be stale, so a renamed column fails the build rather than exporting blanks.
     */
    const schema = parsePrismaSchema(
      fs.readFileSync(path.resolve(__dirname, "..", "..", "..", "..", "prisma", "schema.prisma"), "utf8"),
    );
    for (const [model, fields] of Object.entries(OWNERSHIP_EXPORT_READS)) {
      const parsed = schema.models.get(model);
      expect(parsed, `${model} should be in the schema`).toBeDefined();
      const known = new Set((parsed?.fields ?? []).map((f) => f.name));
      expect(
        fields.filter((f) => !known.has(f)),
        `${model} has no such field, so this export reads a column that is not there`,
      ).toEqual([]);
    }
  });

  it("every declared column has somewhere to read its value from", () => {
    expect(ownershipColumnsWithoutAValue()).toEqual([]);
  });

  it("the file says more than it reads back, and says which is which", () => {
    // Four columns a person fills in; the rest is shown so a round trip tells them what is recorded.
    expect(templateHeaders(OWNERSHIP_SHEET)).toEqual(["Building", "Unit number", "Owner email", "Owned since"]);
    expect(exportHeaders(OWNERSHIP_SHEET).length).toBeGreaterThan(templateHeaders(OWNERSHIP_SHEET).length);
  });

  it("PLANTED: nothing a person fills in is money", () => {
    /*
     * This is the sheet nearest to money in the engine: an owner's units are what the Owner Ledger,
     * the Owner Invoices and the service fee are all computed over. The engine-wide rule in
     * sheet-rules.test.ts reads every declaration; this one is here so the case appears beside the
     * sheet it is about.
     */
    const MONEY = /(rent|fee|charge|balance|amount|deposit|invoice|payment|paid|owed)/i;
    expect(importColumns(OWNERSHIP_SHEET).filter((c) => MONEY.test(c.header) || MONEY.test(c.field))).toEqual([]);
  });
});

describe("one row per unit, and the empty one is the point", () => {
  it("PLANTED: a unit with nobody against it is in the file, with the owner columns blank", async () => {
    const rows = await readOwnershipExportRows(C);

    expect(rows).toHaveLength(3); // the header and two units
    expect(rows[1][at("Building")]).toBe("Baraka Apartments");
    expect(rows[1][at("Unit number")]).toBe("A-101");
    expect(rows[1][at("Owner email")]).toBeNull();
    expect(rows[1][at("Owned since")]).toBeNull();
    expect(rows[1][at("Share")]).toBeNull();
  });

  it("a unit with an owner carries the email the import reads back, and the rest for a person to check", async () => {
    seedOwner("o1", "amina@example.test", "Amina Yusuf");
    h.db.seed("ownership", { id: "own1", companyId: C, unitId: "u1", ownerId: "o1", ownerShare: 10_000, startDate: day("2019-04-03"), endDate: null, isActive: true, isDeleted: false });

    const rows = await readOwnershipExportRows(C);
    const owned = rows.find((r) => r[at("Unit number")] === "A-101")!;

    expect(owned[at("Owner email")]).toBe("amina@example.test");
    expect(owned[at("Owner name")]).toBe("Amina Yusuf");
    expect(owned[at("Owner phone")]).toBe("+252615000111");
    expect((owned[at("Owned since")] as Date).toISOString().slice(0, 10)).toBe("2019-04-03");
    expect(owned[at("Owned until")], "blank means it has no end").toBeNull();
    expect(owned[at("Share")]).toBe("100%");
  });

  it("a jointly owned unit gets one row per owner, biggest share first", async () => {
    /*
     * The only way a 60/40 unit can be shown without a cell that lies. Both rows are rejected on the
     * way back in - the unit already has an owner on record - which is correct: a joint set is made
     * by the sale that creates it (ADR-004 as amended), never by a file.
     */
    seedOwner("o1", "amina@example.test", "Amina Yusuf");
    seedOwner("o2", "faisal@example.test", "Faisal Omar");
    h.db.seed("ownership", { id: "own1", companyId: C, unitId: "u1", ownerId: "o1", ownerShare: 6_000, startDate: day("2019-04-03"), endDate: null, isActive: true, isDeleted: false });
    h.db.seed("ownership", { id: "own2", companyId: C, unitId: "u1", ownerId: "o2", ownerShare: 4_000, startDate: day("2019-04-03"), endDate: null, isActive: true, isDeleted: false });

    const rows = await readOwnershipExportRows(C);
    const forU1 = rows.slice(1).filter((r) => r[at("Unit number")] === "A-101");

    expect(forU1.map((r) => r[at("Share")])).toEqual(["60%", "40%"]);
    expect(forU1.map((r) => r[at("Owner email")])).toEqual(["amina@example.test", "faisal@example.test"]);
  });

  it("an ownership written before ADR-042's backfill reads as the whole unit, not as a blank", async () => {
    // One owner, no share recorded: whole by definition. A blank cell would read as "unknown".
    seedOwner("o1", "amina@example.test", "Amina Yusuf");
    h.db.seed("ownership", { id: "own1", companyId: C, unitId: "u1", ownerId: "o1", startDate: day("2019-04-03"), endDate: null, isActive: true, isDeleted: false });

    const rows = await readOwnershipExportRows(C);
    expect(rows.find((r) => r[at("Unit number")] === "A-101")![at("Share")]).toBe("100%");
  });

  it("an ended ownership leaves the unit looking unowned, because it is", async () => {
    seedOwner("o1", "amina@example.test", "Amina Yusuf");
    h.db.seed("ownership", { id: "own1", companyId: C, unitId: "u1", ownerId: "o1", ownerShare: 10_000, startDate: day("2015-01-01"), endDate: day("2020-06-01"), isActive: false, isDeleted: false });

    const rows = await readOwnershipExportRows(C);
    expect(rows.find((r) => r[at("Unit number")] === "A-101")![at("Owner email")]).toBeNull();
  });
});

describe("the filters, and the ones it refuses", () => {
  beforeEach(() => {
    seedOwner("o1", "amina@example.test", "Amina Yusuf");
    h.db.seed("ownership", { id: "own1", companyId: C, unitId: "u1", ownerId: "o1", ownerShare: 10_000, startDate: day("2019-04-03"), endDate: null, isActive: true, isDeleted: false });
  });

  it("unassignedOnly is the list this file exists for", async () => {
    const rows = await readOwnershipExportRows(C, { unassignedOnly: true });
    expect(rows.slice(1).map((r) => r[at("Unit number")])).toEqual(["A-102"]);
  });

  it("assignedOnly is the same relation read the other way", async () => {
    const rows = await readOwnershipExportRows(C, { assignedOnly: true });
    expect(rows.slice(1).map((r) => r[at("Unit number")])).toEqual(["A-101"]);
  });

  it("a manager's buildings and the units the register leaves out both narrow the file", async () => {
    h.db.seed("building", { id: "b2", companyId: C, name: "Villa Somalia", floors: 2, isDeleted: false, isActive: true, amenities: [] });
    h.db.seed("unit", { id: "u3", companyId: C, buildingId: "b2", unitNumber: "V-1", floorNumber: 1, isDeleted: false });

    expect((await readOwnershipExportRows(C, { onlyBuildingIds: ["b2"] })).slice(1).map((r) => r[at("Unit number")])).toEqual(["V-1"]);
    expect((await readOwnershipExportRows(C, { excludeUnitIds: ["u1", "u3"] })).slice(1).map((r) => r[at("Unit number")])).toEqual(["A-102"]);
  });

  it("PLANTED: a named building is intersected with the caller's own list, never substituted for it", async () => {
    /*
     * The units export let an explicit `buildingId` win outright, with a test saying that was "as
     * the register's own check does" - and the register does the opposite: it DENIES a manager who
     * names a building outside their list. Unreachable today, because a building manager gets 403
     * from the admin router, so this is a trap closed rather than a hole plugged. An out-of-scope
     * building answers an empty file: nothing leaks, and a row reader cannot say "denied".
     */
    h.db.seed("building", { id: "b2", companyId: C, name: "Villa Somalia", floors: 2, isDeleted: false, isActive: true, amenities: [] });
    h.db.seed("unit", { id: "u3", companyId: C, buildingId: "b2", unitNumber: "V-1", floorNumber: 1, isDeleted: false });

    const inScope = await readOwnershipExportRows(C, { buildingId: "b1", onlyBuildingIds: ["b1"] });
    expect(inScope.slice(1).map((r) => r[at("Unit number")])).toEqual(["A-101", "A-102"]);

    const outOfScope = await readOwnershipExportRows(C, { buildingId: "b2", onlyBuildingIds: ["b1"] });
    expect(outOfScope.slice(1), "a building outside the caller's list is an empty file").toEqual([]);
  });

  it("PLANTED: another company's units are not in the file", async () => {
    h.db.seed("building", { id: "b9", companyId: OTHER, name: "Elsewhere", floors: 1, isDeleted: false, isActive: true, amenities: [] });
    h.db.seed("unit", { id: "u9", companyId: OTHER, buildingId: "b9", unitNumber: "X-1", floorNumber: 1, isDeleted: false });

    const rows = await readOwnershipExportRows(C);
    expect(rows.slice(1).map((r) => r[at("Unit number")])).toEqual(["A-101", "A-102"]);
  });

  it("the cap is refused out loud rather than truncating in silence", async () => {
    await expect(readOwnershipExportRows(C, {}, 1)).rejects.toThrow(OwnershipExportTooLargeError);
    expect(OWNERSHIP_EXPORT_ROW_CAP).toBe(20_000);
  });

  it("a filter it cannot honour is refused, not accepted and ignored", () => {
    const occupancy = parseOwnershipExportQuery({ occupancyType: "RENTED" });
    expect(occupancy.ok).toBe(false);
    if (!occupancy.ok) expect(String(occupancy.errors.occupancyType)).toContain("derived from leases");

    const both = parseOwnershipExportQuery({ assignedOnly: "true", unassignedOnly: "true" });
    expect(both.ok, "asking for the owned units and the unowned ones at once is a mistake").toBe(false);

    const nonsense = parseOwnershipExportQuery({ assignedOnly: "perhaps" });
    expect(nonsense.ok).toBe(false);
  });

  it("the filters it does honour come through as themselves", () => {
    const parsed = parseOwnershipExportQuery({ search: " A-10 ", buildingId: "b1", unassignedOnly: "true" });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.filters).toEqual({ search: "A-10", buildingId: "b1", unassignedOnly: true });
  });
});

describe("the shapes the composition root hands in", () => {
  it("PLANTED: a manager's buildings and excluded units reach the reader, rather than looking applied", async () => {
    /*
     * The registration maps the engine's `scope` onto this export's filters. Nothing drove that
     * mapping, so either half could have been dropped and every case above would still have passed -
     * and a manager would have been handed a spreadsheet of the owners of units they cannot see on
     * the screen. The same hole a review found in the units export's `excludeUnitIds`.
     */
    h.db.seed("building", { id: "b2", companyId: C, name: "Villa Somalia", floors: 2, isDeleted: false, isActive: true, amenities: [] });
    h.db.seed("unit", { id: "u3", companyId: C, buildingId: "b2", unitNumber: "V-1", floorNumber: 1, isDeleted: false });
    h.db.seed("unit", { id: "u4", companyId: C, buildingId: "b2", unitNumber: "V-2", floorNumber: 1, isDeleted: false });

    const narrowed = await OWNERSHIP_SOURCE.readRows(C, {}, { onlyIds: ["b2"], excludeUnitIds: ["u4"] });
    expect(narrowed.ok).toBe(true);
    if (narrowed.ok) expect(narrowed.rows.slice(1).map((r) => r[1])).toEqual(["V-1"]);

    const refused = await OWNERSHIP_SOURCE.readRows(C, { occupancyType: "RENTED" }, {});
    expect(refused.ok, "a filter it cannot honour is refused through the port too").toBe(false);
  });
});
