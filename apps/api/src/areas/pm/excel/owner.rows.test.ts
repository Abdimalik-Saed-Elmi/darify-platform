import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE OWNERS EXPORT (item Z, ticket 06, second half).
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { parsePrismaSchema } from "@/architecture/prisma-schema";
import { exportHeaders, importColumns, templateHeaders } from "@/kernel/excel/sheet-declaration";
import { OWNER_SOURCE } from "./owner.registration";
import { OWNER_SHEET } from "./owner.sheet";
import {
  OWNER_EXPORT_READS,
  OWNER_EXPORT_ROW_CAP,
  ownerColumnsWithoutAValue,
  ownerExportCells,
  OwnerExportTooLargeError,
  parseOwnerExportQuery,
  readOwnerExportRows,
} from "./owner.rows";

const C = "665f0000000000000000c001";
const OTHER = "665f0000000000000000c002";
const at = (header: string) => exportHeaders(OWNER_SHEET).indexOf(header);

const seedOwner = (id: string, name: string, email: string, companyId = C, extra: Record<string, unknown> = {}) =>
  h.db.seed("user", { id, companyId, name, email, phone: null, role: "PROPERTY_OWNER", isDeleted: false, isActive: true, ...extra });

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", isActive: true });
  h.db.seed("company", { id: OTHER, name: "Other", currency: "USD", isActive: true });
});

describe("the columns, against the schema rather than against a comment", () => {
  it("PLANTED: every field this file reads is a field of the model it reads it from", () => {
    const schema = parsePrismaSchema(
      fs.readFileSync(path.resolve(__dirname, "..", "..", "..", "..", "prisma", "schema.prisma"), "utf8"),
    );
    for (const [model, fields] of Object.entries(OWNER_EXPORT_READS)) {
      const parsed = schema.models.get(model);
      expect(parsed, `${model} should be in the schema`).toBeDefined();
      const known = new Set((parsed?.fields ?? []).map((f) => f.name));
      expect(fields.filter((f) => !known.has(f)), `${model} has no such field`).toEqual([]);
    }
  });

  it("every declared column has somewhere to read its value from", () => {
    expect(ownerColumnsWithoutAValue()).toEqual([]);
  });

  it("PLANTED: nothing a person fills in is a password or money", () => {
    const BANNED = /(password|secret|token|balance|owed|paid|fee|charge|amount)/i;
    expect(importColumns(OWNER_SHEET).filter((c) => BANNED.test(c.header) || BANNED.test(c.field))).toEqual([]);
    expect(templateHeaders(OWNER_SHEET)).toEqual(["Full name", "Email", "Phone"]);
  });
});

describe("the rows are the owners register's rows", () => {
  it("every live owner of the company, by name, with their unit count", async () => {
    seedOwner("o2", "Faisal Omar", "faisal@example.test");
    seedOwner("o1", "Amina Yusuf", "amina@example.test", C, { phone: "+252615000111" });
    h.db.seed("unit", { id: "u1", companyId: C, buildingId: "b1", unitNumber: "A-101", floorNumber: 1, isDeleted: false });
    h.db.seed("ownership", { id: "own1", companyId: C, unitId: "u1", ownerId: "o1", ownerShare: 10_000, startDate: new Date("2019-04-03T00:00:00.000Z"), endDate: null, isActive: true, isDeleted: false });

    const rows = await readOwnerExportRows(C);
    expect(rows.slice(1).map((r) => r[at("Full name")])).toEqual(["Amina Yusuf", "Faisal Omar"]);
    expect(rows[1][at("Email")]).toBe("amina@example.test");
    expect(rows[1][at("Phone")]).toBe("+252615000111");
    expect(rows[1][at("Units owned")]).toBe(1);
    expect(rows[2][at("Units owned")], "nobody against them, which is what a round trip shows").toBe(0);
    expect(rows[1][at("Status")]).toBe("Active");
  });

  it("PLANTED: a password hash is never in the file", async () => {
    seedOwner("o1", "Amina Yusuf", "amina@example.test", C, { password: "$2a$10$notarealhashbutlongenough" });
    const rows = await readOwnerExportRows(C);
    expect(JSON.stringify(rows)).not.toContain("$2a$10$");
    expect(exportHeaders(OWNER_SHEET)).not.toContain("Password");

    /*
     * And it is not luck. A plant that added `password: true` to the QUERY came back as a hole, and
     * the plant was what was wrong: the cells are built from the declaration's columns over an
     * explicitly constructed five-field row, so nothing the query selects can reach a cell. Proved
     * directly here rather than left as a comment - the cell builder is handed a row carrying a hash
     * and ignores it. A leak would need a password COLUMN, which the declaration test covers.
     */
    const smuggled = ownerExportCells({
      name: "Amina Yusuf",
      email: "amina@example.test",
      phone: null,
      unitsOwned: 0,
      status: "Active",
      password: "$2a$10$notarealhashbutlongenough",
    } as never);
    expect(JSON.stringify(smuggled)).not.toContain("$2a$10$");
  });

  it("PLANTED: a tenant login is not an owner, and neither is another company's owner", async () => {
    seedOwner("o1", "Amina Yusuf", "amina@example.test");
    h.db.seed("user", { id: "t1", companyId: C, name: "Bile", email: "bile@example.test", role: "TENANT", isDeleted: false, isActive: true });
    seedOwner("o9", "Elsewhere", "elsewhere@example.test", OTHER);

    const rows = await readOwnerExportRows(C);
    expect(rows.slice(1).map((r) => r[at("Full name")])).toEqual(["Amina Yusuf"]);
  });

  it("a deleted owner is gone and an inactive one is shown as inactive", async () => {
    seedOwner("o1", "Amina Yusuf", "amina@example.test", C, { isActive: false });
    seedOwner("o2", "Deleted Person", "gone@example.test", C, { isDeleted: true });

    const rows = await readOwnerExportRows(C);
    expect(rows.slice(1).map((r) => r[at("Full name")])).toEqual(["Amina Yusuf"]);
    expect(rows[1][at("Status")]).toBe("Inactive");

    expect((await readOwnerExportRows(C, { isActive: true })).slice(1)).toEqual([]);
  });

  it("the search is over the name, the email and the phone", async () => {
    seedOwner("o1", "Amina Yusuf", "amina@example.test", C, { phone: "+252615000111" });
    seedOwner("o2", "Faisal Omar", "faisal@example.test", C, { phone: "+252615000222" });

    expect((await readOwnerExportRows(C, { search: "faisal" })).slice(1).map((r) => r[at("Full name")])).toEqual(["Faisal Omar"]);
    expect((await readOwnerExportRows(C, { search: "000111" })).slice(1).map((r) => r[at("Full name")])).toEqual(["Amina Yusuf"]);
  });

  it("the cap is refused out loud rather than truncating in silence", async () => {
    seedOwner("o1", "Amina Yusuf", "amina@example.test");
    seedOwner("o2", "Faisal Omar", "faisal@example.test");
    await expect(readOwnerExportRows(C, {}, 1)).rejects.toThrow(OwnerExportTooLargeError);
    expect(OWNER_EXPORT_ROW_CAP).toBe(20_000);
  });

  it("a filter it cannot honour is refused, not accepted and ignored", async () => {
    const byBuilding = parseOwnerExportQuery({ buildingId: "b1" });
    expect(byBuilding.ok).toBe(false);
    if (!byBuilding.ok) expect(String(byBuilding.errors.buildingId)).toContain("unit owners sheet");

    const refused = await OWNER_SOURCE.readRows(C, { buildingId: "b1" }, {});
    expect(refused.ok, "and refused through the port too").toBe(false);
  });

  it("the filters it does honour come through as themselves", () => {
    const parsed = parseOwnerExportQuery({ search: " amina ", isActive: "false" });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.filters).toEqual({ search: "amina", isActive: false });
  });
});
