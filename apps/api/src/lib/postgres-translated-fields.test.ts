import { afterEach, describe, expect, it, vi } from "vitest";
import { buildTranslator, TranslatedFieldError, type DmmfModel } from "./postgres-translated-fields";

/*
 * Ticket 53. Two things are pinned here.
 *
 * 1. THE MONGODB ARM IS THE CLIENT IT WAS: lib/prisma.ts's default export, with SUKAAN_DB unset or
 *    mongo, is the very object it constructed (globalThis.__prisma), not an extended client.
 * 2. THE TRANSLATION, on a model graph shaped like schema.postgres.prisma's (inline, because CI's
 *    unit job generates only the MongoDB client; the real DMMF is checked when lib/prisma.ts builds
 *    the translator on PostgreSQL, which the harness boot exercises).
 * Each translation case asserts an exact output, so a translator that passes everything through
 * unchanged, or drops a key, fails.
 */

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("lib/prisma on MongoDB: the export is the constructed client, unextended", () => {
  for (const env of [undefined, "mongo", "anything-else"]) {
    it(`SUKAAN_DB=${String(env)}`, async () => {
      vi.resetModules();
      vi.stubEnv("SUKAAN_DB", env === undefined ? "" : env);
      globalThis.__prisma = undefined;
      const mod = await import("./prisma");
      expect(mod.default).toBe(globalThis.__prisma);
      await mod.default.$disconnect();
      globalThis.__prisma = undefined;
    });
  }
});

const s = (name: string) => ({ name, kind: "scalar", type: "String", isList: false });
const o = (name: string, type: string, isList: boolean) => ({ name, kind: "object", type, isList });
const MODELS: DmmfModel[] = [
  { name: "Company", fields: [s("id"), o("utilityCompanies", "UtilityCompany", true)] },
  {
    name: "UtilityCompany",
    fields: [s("id"), s("name"), s("companyId"), o("parentCompany", "Company", false), o("assignedBuildings", "UtilityCompanyBuilding", true), o("userLinks", "UserUtilityCompany", true), o("bills", "UtilityBill", true)],
  },
  { name: "UtilityCustomer", fields: [s("id"), s("companyId")] },
  { name: "UtilityBill", fields: [s("id"), s("companyId"), s("utilityCompanyId"), o("utilityCompany", "UtilityCompany", false)] },
  { name: "UtilityCompanyBuilding", fields: [s("utilityCompanyId"), s("buildingId")] },
  { name: "UserUtilityCompany", fields: [s("userId"), s("utilityCompanyId")] },
  { name: "User", fields: [s("id"), s("email"), s("utilityCompanyId"), o("utilityCompanyLinks", "UserUtilityCompany", true), o("utilityCompany", "UtilityCompany", false)] },
];
const t = buildTranslator(MODELS);
const USER_LINKS = { utilityCompanyLinks: { select: { utilityCompanyId: true } } };
const BUILDINGS = { assignedBuildings: { select: { buildingId: true } } };

describe("the table is checked against the schema", () => {
  it("refuses a schema that still has the legacy name", () => {
    const stale = MODELS.map((m) => (m.name === "UtilityBill" ? { ...m, fields: [...m.fields, s("parentCompanyId")] } : m));
    expect(() => buildTranslator(stale)).toThrow(TranslatedFieldError);
  });
  it("refuses a schema without the join relation", () => {
    const gone = MODELS.map((m) => (m.name === "User" ? { ...m, fields: m.fields.filter((f) => f.name !== "utilityCompanyLinks") } : m));
    expect(() => buildTranslator(gone)).toThrow(TranslatedFieldError);
  });
});

describe("parentCompanyId <-> companyId", () => {
  it("where, select, orderBy and the row", () => {
    expect(
      t.args("UtilityCompany", "findMany", {
        where: { parentCompanyId: "C", OR: [{ parentCompanyId: { in: ["C"] } }] },
        select: { id: true, parentCompanyId: true },
        orderBy: [{ parentCompanyId: "asc" }],
      }),
    ).toEqual({
      where: { companyId: "C", OR: [{ companyId: { in: ["C"] } }] },
      select: { id: true, companyId: true },
      orderBy: [{ companyId: "asc" }],
    });
    expect(t.result("UtilityCompany", "findMany", [{ id: "u", companyId: "C" }])).toEqual([{ id: "u", parentCompanyId: "C" }]);
  });
  it("a relation filter and a nested include reach the related model", () => {
    expect(
      t.args("Company", "findFirst", {
        where: { utilityCompanies: { some: { parentCompanyId: "C" } } },
        include: { utilityCompanies: { where: { parentCompanyId: "C" }, select: { parentCompanyId: true } } },
      }),
    ).toEqual({
      where: { utilityCompanies: { some: { companyId: "C" } } },
      include: { utilityCompanies: { where: { companyId: "C" }, select: { companyId: true } } },
    });
    expect(t.result("Company", "findFirst", { id: "C", utilityCompanies: [{ companyId: "C" }] })).toEqual({
      id: "C",
      utilityCompanies: [{ parentCompanyId: "C" }],
    });
  });
  it("data, and the count/aggregate shapes", () => {
    expect(t.args("UtilityBill", "create", { data: { parentCompanyId: "C", utilityCompanyId: "u" } })).toEqual({
      data: { companyId: "C", utilityCompanyId: "u" },
    });
    expect(t.args("UtilityCustomer", "count", { where: { parentCompanyId: "C" } })).toEqual({ where: { companyId: "C" } });
    expect(t.args("UtilityBill", "groupBy", { by: ["parentCompanyId"], _count: { parentCompanyId: true } })).toEqual({
      by: ["companyId"],
      _count: { companyId: true },
    });
    expect(t.result("UtilityBill", "groupBy", [{ companyId: "C", _count: { companyId: 2 } }])).toEqual([
      { parentCompanyId: "C", _count: { parentCompanyId: 2 } },
    ]);
  });
  it("a model without the rename is left alone", () => {
    expect(t.args("User", "count", { where: { utilityCompanyId: "u" } })).toEqual({ where: { utilityCompanyId: "u" } });
  });
});

describe("User.utilityCompanyIds <-> user_utility_company", () => {
  it("select becomes a nested select and the row carries the array again (sorted)", () => {
    expect(t.args("User", "findUnique", { where: { id: "x" }, select: { id: true, utilityCompanyIds: true } })).toEqual({
      where: { id: "x" },
      select: { id: true, ...USER_LINKS },
    });
    expect(t.result("User", "findUnique", { id: "x", utilityCompanyLinks: [{ utilityCompanyId: "b" }, { utilityCompanyId: "a" }] })).toEqual({
      id: "x",
      utilityCompanyIds: ["a", "b"],
    });
  });
  it("a read without a select gets the array, as MongoDB returns a scalar list by default", () => {
    expect(t.args("User", "findFirst", { where: { email: "e" } })).toEqual({ where: { email: "e" }, include: USER_LINKS });
    expect(t.args("User", "findMany", undefined)).toEqual({ include: USER_LINKS });
    expect(t.args("UtilityBill", "findMany", { include: { utilityCompany: true } })).toEqual({ include: { utilityCompany: { include: BUILDINGS } } });
    expect(t.args("User", "findFirst", { omit: { utilityCompanyIds: true } })).toEqual({});
    expect(t.args("User", "count", { where: { email: "e" } })).toEqual({ where: { email: "e" } });
  });
  it("has / hasSome / isEmpty become relation filters, inside NOT too", () => {
    expect(t.args("User", "findMany", { where: { NOT: [{ utilityCompanyIds: { has: "u" } }] }, select: { id: true } })).toEqual({
      where: { NOT: [{ AND: [{ utilityCompanyLinks: { some: { utilityCompanyId: "u" } } }] }] },
      select: { id: true },
    });
    expect(t.args("User", "count", { where: { utilityCompanyIds: { hasSome: ["a"] } } })).toEqual({
      where: { AND: [{ utilityCompanyLinks: { some: { utilityCompanyId: { in: ["a"] } } } }] },
    });
    expect(t.args("User", "count", { where: { utilityCompanyIds: { isEmpty: true } } })).toEqual({
      where: { AND: [{ utilityCompanyLinks: { none: {} } }] },
    });
    expect(() => t.args("User", "count", { where: { utilityCompanyIds: { equals: ["a"] } } })).toThrow(TranslatedFieldError);
  });
  it("writes: create, update replace, push, and a many-write is refused", () => {
    expect(t.args("User", "create", { data: { email: "e", utilityCompanyIds: ["a", "a", "b"] }, select: { id: true } })).toEqual({
      data: { email: "e", utilityCompanyLinks: { create: [{ utilityCompanyId: "a" }, { utilityCompanyId: "b" }] } },
      select: { id: true },
    });
    expect(t.args("User", "update", { where: { id: "x" }, data: { utilityCompanyIds: [] }, select: { id: true } })).toEqual({
      where: { id: "x" },
      data: { utilityCompanyLinks: { deleteMany: {}, create: [] } },
      select: { id: true },
    });
    expect(t.args("User", "update", { where: { id: "x" }, data: { utilityCompanyIds: { push: "c" } }, select: { id: true } })).toEqual({
      where: { id: "x" },
      data: { utilityCompanyLinks: { createMany: { data: [{ utilityCompanyId: "c" }], skipDuplicates: true } } },
      select: { id: true },
    });
    expect(() => t.args("User", "updateMany", { where: {}, data: { utilityCompanyIds: [] } })).toThrow(TranslatedFieldError);
  });
});

describe("UtilityCompany.assignedBuildingIds <-> utility_company_building", () => {
  it("default read, select and row", () => {
    expect(t.args("UtilityCompany", "findFirst", { where: { parentCompanyId: "C" } })).toEqual({ where: { companyId: "C" }, include: BUILDINGS });
    expect(
      t.result("UtilityCompany", "findFirst", { id: "u", companyId: "C", assignedBuildings: [{ buildingId: "b2" }, { buildingId: "b1" }], parentCompany: { id: "C" } }),
    ).toEqual({ id: "u", parentCompanyId: "C", assignedBuildingIds: ["b1", "b2"], parentCompany: { id: "C" } });
    expect(t.args("UtilityCompany", "findFirst", { select: { assignedBuildingIds: true, users: undefined } })).toEqual({ select: { ...BUILDINGS, users: undefined } });
  });
  it("create with the array and the rename together", () => {
    expect(t.args("UtilityCompany", "create", { data: { name: "n", parentCompanyId: "C", assignedBuildingIds: ["b"] } })).toEqual({
      data: { name: "n", companyId: "C", assignedBuildings: { create: [{ buildingId: "b" }] } },
      include: BUILDINGS,
    });
  });
});
