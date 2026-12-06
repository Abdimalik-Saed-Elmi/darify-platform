import { afterEach, describe, expect, it, vi } from "vitest";
import { buildTranslator, missingOnPostgres, TranslatedFieldError, type DmmfModel } from "./postgres-translated-fields";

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
  { name: "PromoCode", fields: [s("id"), s("code"), s("scope"), o("companyLinks", "PromoCodeCompany", true)] },
  { name: "PromoCodeCompany", fields: [s("promoCodeId"), s("companyId")] },
];
/*
 * The MongoDB side of the same graph: exactly the six fields the real DMMF diff finds missing on
 * PostgreSQL (missing-on-postgres.txt), on models that otherwise match.
 */
const sl = (name: string) => ({ name, kind: "scalar", type: "String", isList: true });
const MONGO: DmmfModel[] = [
  { name: "Company", fields: [s("id"), o("utilityCompanies", "UtilityCompany", true)] },
  { name: "UtilityCompany", fields: [s("id"), s("name"), s("parentCompanyId"), o("parentCompany", "Company", false), sl("assignedBuildingIds"), o("bills", "UtilityBill", true)] },
  { name: "UtilityCustomer", fields: [s("id"), s("parentCompanyId")] },
  { name: "UtilityBill", fields: [s("id"), s("parentCompanyId"), s("utilityCompanyId"), o("utilityCompany", "UtilityCompany", false)] },
  { name: "User", fields: [s("id"), s("email"), s("utilityCompanyId"), sl("utilityCompanyIds"), o("utilityCompany", "UtilityCompany", false)] },
  { name: "PromoCode", fields: [s("id"), s("code"), s("scope"), sl("companyIds")] },
];
const t = buildTranslator(MODELS, MONGO);
const PROMO_LINKS = { companyLinks: { select: { companyId: true } } };
const USER_LINKS = { utilityCompanyLinks: { select: { utilityCompanyId: true } } };
const BUILDINGS = { assignedBuildings: { select: { buildingId: true } } };

describe("the table is checked against the schema", () => {
  it("refuses a schema that still has the legacy name", () => {
    const stale = MODELS.map((m) => (m.name === "UtilityBill" ? { ...m, fields: [...m.fields, s("parentCompanyId")] } : m));
    expect(() => buildTranslator(stale, MONGO)).toThrow(TranslatedFieldError);
  });
  it("refuses a schema without the join relation", () => {
    const gone = MODELS.map((m) => (m.name === "User" ? { ...m, fields: m.fields.filter((f) => f.name !== "utilityCompanyLinks") } : m));
    expect(() => buildTranslator(gone, MONGO)).toThrow(TranslatedFieldError);
  });
});

describe("COMPLETENESS: a MongoDB field PostgreSQL lacks must be translated or excluded by name", () => {
  it("clean: the six missing fields are exactly the six the table covers", () => {
    expect(missingOnPostgres(MODELS, MONGO)).toEqual([
      "PromoCode.companyIds",
      "User.utilityCompanyIds",
      "UtilityBill.parentCompanyId",
      "UtilityCompany.assignedBuildingIds",
      "UtilityCompany.parentCompanyId",
      "UtilityCustomer.parentCompanyId",
    ]);
    expect(() => buildTranslator(MODELS, MONGO)).not.toThrow();
  });
  it("PLANT: a seventh MongoDB field nobody named stops construction, and is named", () => {
    const planted = MONGO.map((m) => (m.name === "PromoCode" ? { ...m, fields: [...m.fields, s("plantedDroppedField")] } : m));
    expect(missingOnPostgres(MODELS, planted)).toContain("PromoCode.plantedDroppedField"); // the plant landed
    expect(() => buildTranslator(MODELS, planted)).toThrow(/PromoCode.plantedDroppedField/);
  });
  it("PLANT: a whole MongoDB model PostgreSQL lacks stops construction", () => {
    expect(() => buildTranslator(MODELS, [...MONGO, { name: "Gone", fields: [s("id")] }])).toThrow(/Gone.*/);
  });
});

describe("PromoCode.companyIds <-> promo_code_company (the sixth field, promo-code.service.ts)", () => {
  it("findUnique with no select (service :20) gets the array back, sorted", () => {
    expect(t.args("PromoCode", "findUnique", { where: { code: "X" } })).toEqual({ where: { code: "X" }, include: PROMO_LINKS });
    expect(t.result("PromoCode", "findUnique", { id: "p", code: "X", companyLinks: [{ companyId: "c2" }, { companyId: "c1" }] })).toEqual({
      id: "p",
      code: "X",
      companyIds: ["c1", "c2"],
    });
    expect(t.result("PromoCode", "findUnique", { id: "p", companyLinks: [] })).toEqual({ id: "p", companyIds: [] });
  });
  it("select, and has/hasSome/isEmpty filters", () => {
    expect(t.args("PromoCode", "findMany", { select: { id: true, companyIds: true } })).toEqual({ select: { id: true, ...PROMO_LINKS } });
    expect(t.args("PromoCode", "count", { where: { companyIds: { has: "c" } } })).toEqual({ where: { AND: [{ companyLinks: { some: { companyId: "c" } } }] } });
    expect(t.args("PromoCode", "count", { where: { companyIds: { hasSome: ["c"] } } })).toEqual({ where: { AND: [{ companyLinks: { some: { companyId: { in: ["c"] } } } }] } });
    expect(t.args("PromoCode", "count", { where: { companyIds: { isEmpty: false } } })).toEqual({ where: { AND: [{ companyLinks: { some: {} } }] } });
  });
  it("create (service :135) and update (service :153) with the array", () => {
    expect(t.args("PromoCode", "create", { data: { code: "X", companyIds: ["c1", "c1", "c2"] } })).toEqual({
      data: { code: "X", companyLinks: { create: [{ companyId: "c1" }, { companyId: "c2" }] } },
      include: PROMO_LINKS,
    });
    expect(t.args("PromoCode", "create", { data: { code: "X", companyIds: [] } })).toEqual({ data: { code: "X", companyLinks: { create: [] } }, include: PROMO_LINKS });
    expect(t.args("PromoCode", "update", { where: { id: "p" }, data: { companyIds: ["c3"] } })).toEqual({
      where: { id: "p" },
      data: { companyLinks: { deleteMany: {}, create: [{ companyId: "c3" }] } },
      include: PROMO_LINKS,
    });
    expect(t.args("PromoCode", "update", { where: { id: "p" }, data: { isActive: false } })).toEqual({ where: { id: "p" }, data: { isActive: false }, include: PROMO_LINKS });
    expect(() => t.args("PromoCode", "updateMany", { where: {}, data: { companyIds: [] } })).toThrow(TranslatedFieldError);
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

/*
 * TICKET 63 - WHERE NULL SORTS. MongoDB was measured (docs/docs/findings/M2-null-ordering-1202/
 * measure-both-directions.json) to sort null/missing FIRST ascending and LAST descending; PostgreSQL's
 * default is the reverse on both. The PostgreSQL arm's orderBy walk writes `{ sort, nulls }` on every
 * NULLABLE scalar key (DMMF isRequired === false). Every case asserts an exact output, so a walk that
 * writes NULLS LAST on ascending (the planted regression), drops the clause, or puts it on a required
 * key fails here. The MongoDB arm is pinned unextended by the first describe in this file.
 */
describe("ticket 63: NULL placement on the PostgreSQL arm reproduces MongoDB's", () => {
  const n = (name: string) => ({ name, kind: "scalar", type: "String", isList: false, isRequired: false });
  const r = (name: string) => ({ name, kind: "scalar", type: "String", isList: false, isRequired: true });
  const NULL_MODELS: DmmfModel[] = [
    ...MODELS.map((m) => (m.name === "UtilityCompany" ? { ...m, fields: m.fields.map((f) => (f.name === "companyId" ? { ...f, isRequired: false } : f)) } : m)),
    { name: "AuditLog", fields: [r("id"), r("action"), n("userName"), r("timestamp"), n("buildingId"), o("building", "Building", false), { name: "tags", kind: "scalar", type: "String", isList: true, isRequired: false }] },
    { name: "Building", fields: [r("id"), r("name"), n("code"), o("logs", "AuditLog", true)] },
  ];
  const tn = buildTranslator(NULL_MODELS, [...MONGO, { name: "AuditLog", fields: [] }, { name: "Building", fields: [] }]);
  const ASC = { sort: "asc", nulls: "first" };
  const DESC = { sort: "desc", nulls: "last" };

  it("lane 52's shape: { [sortBy]: sortOrder } on a nullable key, both directions", () => {
    expect(tn.args("AuditLog", "findMany", { skip: 0, take: 20, orderBy: { userName: "asc" } })).toEqual({ skip: 0, take: 20, orderBy: { userName: ASC } });
    expect(tn.args("AuditLog", "findMany", { orderBy: { userName: "desc" } })).toEqual({ orderBy: { userName: DESC } });
  });
  it("a required key is left exactly as written (Prisma rejects nulls there)", () => {
    expect(tn.args("AuditLog", "findMany", { orderBy: { timestamp: "desc" } })).toEqual({ orderBy: { timestamp: "desc" } });
    expect(tn.args("AuditLog", "findMany", { orderBy: [{ action: "asc" }, { userName: "asc" }] })).toEqual({ orderBy: [{ action: "asc" }, { userName: ASC }] });
  });
  it("an explicit nulls is kept; a bare { sort } gets MongoDB's", () => {
    expect(tn.args("AuditLog", "findMany", { orderBy: { userName: { sort: "asc", nulls: "last" } } })).toEqual({ orderBy: { userName: { sort: "asc", nulls: "last" } } });
    expect(tn.args("AuditLog", "findMany", { orderBy: { userName: { sort: "desc" } } })).toEqual({ orderBy: { userName: DESC } });
  });
  it("relation orderBy, a nested include's orderBy and a groupBy reach the clause; aggregates pass through", () => {
    expect(tn.args("AuditLog", "findMany", { orderBy: { building: { code: "asc", name: "asc" } } })).toEqual({ orderBy: { building: { code: ASC, name: "asc" } } });
    expect(tn.args("Building", "findUnique", { where: { id: "b" }, include: { logs: { orderBy: { userName: "desc" } } } })).toEqual({
      where: { id: "b" },
      include: { logs: { orderBy: { userName: DESC } } },
    });
    expect(tn.args("AuditLog", "groupBy", { by: ["userName"], orderBy: { userName: "asc" }, _count: true })).toEqual({ by: ["userName"], orderBy: { userName: ASC }, _count: true });
    expect(tn.args("AuditLog", "groupBy", { by: ["userName"], orderBy: { _max: { userName: "asc" } } })).toEqual({ by: ["userName"], orderBy: { _max: { userName: "asc" } } });
  });
  it("a renamed key is renamed AND gets the clause when the PostgreSQL column is nullable", () => {
    expect((tn.args("UtilityCompany", "findMany", { orderBy: [{ parentCompanyId: "asc" }] }) as { orderBy: unknown }).orderBy).toEqual([{ companyId: ASC }]);
  });
  it("an OPTIONAL ENUM gets the clause (DMMF kind \"enum\", not \"scalar\"); a required enum does not", () => {
    const e = (name: string, isRequired: boolean) => ({ name, kind: "enum", type: "PosSaleStatus", isList: false, isRequired });
    const te = buildTranslator([...NULL_MODELS, { name: "PosSale", fields: [r("id"), e("status", false), e("kind", true)] }], [...MONGO, { name: "AuditLog", fields: [] }, { name: "Building", fields: [] }, { name: "PosSale", fields: [] }]);
    expect(te.args("PosSale", "findMany", { orderBy: [{ status: "asc" }, { status: "desc" }, { kind: "asc" }] })).toEqual({ orderBy: [{ status: ASC }, { status: DESC }, { kind: "asc" }] });
  });
  it("a model graph with no isRequired (every inline model above) is untouched - no clause is invented", () => {
    expect((t.args("UtilityCompany", "findMany", { orderBy: { name: "asc" } }) as { orderBy: unknown }).orderBy).toEqual({ name: "asc" });
  });
});


/*
 * TICKET 64 (the owner's option C): THE SEARCH REWRITE, WHICH IS THE WHOLE OF THE MECHANISM'S CODE.
 *
 * 0003 gives the 16 ordered-AND-searched columns `COLLATE "C"` (MongoDB's byte order) and 0004 adds
 * each a PostgreSQL-GENERATED `<col>_folded`. `C`'s ctype folds ASCII only, so an `ILIKE` left on the
 * source column would stop matching the accented case MongoDB matches - the rewrite onto the
 * companion is what repairs it, and it must happen everywhere a `where` can reach: at the top level,
 * inside AND/OR/NOT, and through a relation filter. Each case asserts the EXACT output, so a
 * translator that passes the insensitive filter through unchanged fails.
 */
describe("ticket 64: an insensitive search is rewritten onto the folded companion column", () => {
  const r = (name: string) => ({ name, kind: "scalar", type: "String", isList: false, isRequired: true });
  const n = (name: string) => ({ name, kind: "scalar", type: "String", isList: false, isRequired: false });
  const FOLD_MODELS: DmmfModel[] = [
    ...MODELS,
    { name: "Supplier", fields: [r("id"), r("name"), n("nameFolded"), n("phone"), r("companyId"), o("company", "Company", false)] },
    { name: "Invoice", fields: [r("id"), r("invoiceNumber"), n("invoiceNumberFolded"), o("supplier", "Supplier", false)] },
  ];
  const tf = buildTranslator(FOLD_MODELS, [...MONGO, { name: "Supplier", fields: [] }, { name: "Invoice", fields: [] }]);

  it("contains + mode insensitive becomes contains on the companion, with the needle folded", () => {
    expect(tf.args("Supplier", "findMany", { where: { name: { contains: "\u00f6m", mode: "insensitive" } } })).toEqual({
      where: { nameFolded: { contains: "\u00f6m" } },
    });
    // The fold is simple case folding, so the capital form folds to the same needle the column holds.
    expect(tf.args("Supplier", "findMany", { where: { name: { contains: "\u00d6M", mode: "insensitive" } } })).toEqual({
      where: { nameFolded: { contains: "\u00f6m" } },
    });
  });

  it("the source column itself is NEVER touched by the rewrite: no mode, no ILIKE, nothing left behind", () => {
    const out = tf.args("Supplier", "findMany", { where: { name: { contains: "x", mode: "insensitive" } } }) as { where: Record<string, unknown> };
    expect(out.where.name).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain("insensitive");
  });

  it("equals, startsWith and endsWith fold too (payment_method.name is searched with equals)", () => {
    expect(tf.args("Supplier", "findMany", { where: { name: { equals: "WaafiPay", mode: "insensitive" } } })).toEqual({ where: { nameFolded: { equals: "waafipay" } } });
    expect(tf.args("Supplier", "findMany", { where: { name: { startsWith: "A", mode: "insensitive" } } })).toEqual({ where: { nameFolded: { startsWith: "a" } } });
    expect(tf.args("Supplier", "findMany", { where: { name: { endsWith: "Z", mode: "insensitive" } } })).toEqual({ where: { nameFolded: { endsWith: "z" } } });
  });

  it("the lane's own shape: OR over a folded column and an unfolded one, inside AND", () => {
    expect(
      tf.args("Supplier", "findMany", {
        where: { companyId: "c1", AND: [{ OR: [{ name: { contains: "\u00f6m", mode: "insensitive" } }, { phone: { contains: "\u00f6m", mode: "insensitive" } }] }] },
        orderBy: { name: "asc" },
        take: 500,
      }),
    ).toEqual({
      where: { companyId: "c1", AND: [{ OR: [{ nameFolded: { contains: "\u00f6m" } }, { phone: { contains: "\u00f6m", mode: "insensitive" } }] }] },
      orderBy: { name: "asc" },
      take: 500,
    });
  });

  it("ORDER IS NOT TOUCHED: orderBy keeps reading the source column, which is why it is COLLATE \"C\"", () => {
    expect(tf.args("Supplier", "findMany", { orderBy: [{ name: "asc" }], where: { name: { contains: "a", mode: "insensitive" } } })).toEqual({
      orderBy: [{ name: "asc" }],
      where: { nameFolded: { contains: "a" } },
    });
  });

  it("through a relation filter, and under NOT", () => {
    expect(tf.args("Invoice", "findMany", { where: { supplier: { is: { name: { contains: "B", mode: "insensitive" } } } } })).toEqual({
      where: { supplier: { is: { nameFolded: { contains: "b" } } } },
    });
    expect(tf.args("Supplier", "findMany", { where: { NOT: { name: { contains: "B", mode: "insensitive" } } } })).toEqual({ where: { NOT: { nameFolded: { contains: "b" } } } });
  });

  it("a CASE-SENSITIVE filter on the same column is left alone: byte matching already agrees with MongoDB", () => {
    expect(tf.args("Supplier", "findMany", { where: { name: { contains: "\u00d6m" } } })).toEqual({ where: { name: { contains: "\u00d6m" } } });
    expect(tf.args("Supplier", "findMany", { where: { name: "\u00d6mer" } })).toEqual({ where: { name: "\u00d6mer" } });
  });

  it("a column with NO companion keeps mode: insensitive (it is not COLLATE \"C\", so its ILIKE still folds)", () => {
    expect(tf.args("Supplier", "findMany", { where: { phone: { contains: "61", mode: "insensitive" } } })).toEqual({ where: { phone: { contains: "61", mode: "insensitive" } } });
  });

  it("AN INSENSITIVE OPERATOR IT CANNOT FOLD REFUSES, rather than leaving an ILIKE on a C column", () => {
    expect(() => tf.args("Supplier", "findMany", { where: { name: { in: ["a", "b"], mode: "insensitive" } } })).toThrow(TranslatedFieldError);
    expect(() => tf.args("Supplier", "findMany", { where: { name: { in: ["a"], mode: "insensitive" } } })).toThrow(/has no folded-companion translation/);
    expect(() => tf.args("Supplier", "findMany", { where: { name: { contains: null, mode: "insensitive" } } })).toThrow(/must carry a string to fold/);
    expect(() => tf.args("Supplier", "findMany", { where: { name: { mode: "insensitive" } } })).toThrow(/names no operator to fold/);
  });

  /*
   * TICKET 87. The insensitive branch above tests `mode` at the TOP of a field filter only, so a
   * `mode` written one level down - under a field-level `not` - used to fall through to the source
   * column untouched. Measured (scripts/m2/probe-nested-not-mode.ts, both engines on scratch
   * databases): Prisma's NestedStringFilter has no `mode`, so BOTH engines reject that shape with
   * "Unknown argument `mode`" - it was never a silent ILIKE, but the guarantee belonged to an engine
   * validator rather than to this seam. Now the seam refuses it itself, by name, at any depth.
   */
  it("ticket 87: a `mode` nested under a field-level `not` on a companion-bearing key REFUSES, it does not pass through", () => {
    expect(() => tf.args("Supplier", "findMany", { where: { name: { not: { contains: "\u00f6", mode: "insensitive" } } } })).toThrow(TranslatedFieldError);
    expect(() => tf.args("Supplier", "findMany", { where: { name: { not: { contains: "\u00f6", mode: "insensitive" } } } })).toThrow(/nested under "not"/);
    // at any depth, beside other operators, and through every path a `where` can take
    expect(() => tf.args("Supplier", "findMany", { where: { name: { not: { not: { equals: "a", mode: "insensitive" } } } } })).toThrow(/nested under "not\.not"/);
    expect(() => tf.args("Supplier", "findMany", { where: { name: { startsWith: "a", not: { contains: "b", mode: "insensitive" } } } })).toThrow(TranslatedFieldError);
    expect(() => tf.args("Supplier", "findMany", { where: { OR: [{ NOT: { name: { not: { contains: "b", mode: "insensitive" } } } }] } })).toThrow(TranslatedFieldError);
    expect(() => tf.args("Invoice", "findMany", { where: { supplier: { is: { name: { not: { contains: "b", mode: "insensitive" } } } } } })).toThrow(TranslatedFieldError);
    expect(() => tf.args("Invoice", "count", { where: { invoiceNumber: { not: { contains: "b", mode: "insensitive" } } } })).toThrow(TranslatedFieldError);
  });

  it("ticket 87: an insensitive `not` written the way Prisma accepts it (mode beside not) still refuses, for the measured reason", () => {
    // MongoDB answers these and matches an explicit-null row; PostgreSQL's NOT drops NULL. A
    // translation would have to reproduce that, so until a route needs it the seam refuses loudly.
    expect(() => tf.args("Supplier", "findMany", { where: { name: { mode: "insensitive", not: { contains: "\u00d6" } } } })).toThrow(/insensitive filter "not"/);
    expect(() => tf.args("Supplier", "findMany", { where: { name: { mode: "insensitive", not: "\u00d6m" } } })).toThrow(/insensitive filter "not"/);
  });

  it("ticket 87: a `not` with no `mode` anywhere, and a nested mode on a column with NO companion, are left alone", () => {
    expect(tf.args("Supplier", "findMany", { where: { name: { not: { contains: "\u00d6" } } } })).toEqual({ where: { name: { not: { contains: "\u00d6" } } } });
    expect(tf.args("Supplier", "findMany", { where: { name: { not: "x" } } })).toEqual({ where: { name: { not: "x" } } });
    expect(tf.args("Supplier", "findMany", { where: { name: { not: null } } })).toEqual({ where: { name: { not: null } } });
    expect(tf.args("Supplier", "findMany", { where: { phone: { not: { contains: "6", mode: "insensitive" } } } })).toEqual({
      where: { phone: { not: { contains: "6", mode: "insensitive" } } },
    });
  });

  it("the companion set is a DMMF DIFF, not a list: no `<field>Folded` in the model, no rewrite", () => {
    const bare = buildTranslator([...MODELS, { name: "Supplier", fields: [r("id"), r("name")] }], [...MONGO, { name: "Supplier", fields: [] }]);
    expect(bare.args("Supplier", "findMany", { where: { name: { contains: "a", mode: "insensitive" } } })).toEqual({ where: { name: { contains: "a", mode: "insensitive" } } });
  });
});

/*
 * TICKET 93: A NEGATION OVER A NULLABLE COLUMN ANSWERS THE WAY MONGODB DOES.
 *
 * Measured on scratch databases of both engines (scripts/m2/probe-not-on-nullable.ts,
 * docs/docs/findings/M2-not-on-nullable-1206/): MongoDB evaluates a filter on an explicit-null field
 * with TWO-VALUED logic - `{ f: { not: "x" } }`, `{ f: { notIn: [...] } }` and `NOT: { f: "x" }` all
 * MATCH the null row - while PostgreSQL's three-valued `NULL <> 'x'` is NULL and drops it. The seam
 * makes each nullable leaf two-valued with MongoDB's own truth value for null:
 *   - a leaf that MongoDB's null SATISFIES (a negation) gains `OR f IS NULL`, wherever it is;
 *   - a leaf that MongoDB's null FAILS, written inside a negation (NOT, every, isNot), gains
 *     `AND f IS NOT NULL`, so the negation above it sees FALSE rather than NULL.
 * Required columns, `not: null`, `{ f: null }` and a positive leaf outside any negation are untouched.
 */
describe("ticket 93: a negation over a nullable column matches NULL the way MongoDB does", () => {
  const r = (name: string) => ({ name, kind: "scalar", type: "String", isList: false, isRequired: true });
  const n = (name: string) => ({ name, kind: "scalar", type: "String", isList: false, isRequired: false });
  const N_MODELS: DmmfModel[] = [
    ...MODELS.map((m) => (m.name === "User" ? { ...m, fields: m.fields.map((f) => (f.name === "utilityCompanyId" ? { ...f, isRequired: false } : f)) } : m)),
    {
      name: "AuditLog",
      fields: [r("id"), r("action"), n("userName"), n("buildingId"), o("building", "Building", false), { name: "meta", kind: "scalar", type: "Json", isList: false, isRequired: false }, { name: "tags", kind: "scalar", type: "String", isList: true, isRequired: false }],
    },
    { name: "Building", fields: [r("id"), r("name"), n("code"), o("logs", "AuditLog", true)] },
  ];
  const tn = buildTranslator(N_MODELS, [...MONGO, { name: "AuditLog", fields: [] }, { name: "Building", fields: [] }]);
  const orNull = (f: string, v: unknown) => ({ OR: [{ [f]: v }, { [f]: null }] });
  const andSet = (f: string, v: unknown) => ({ AND: [{ [f]: v }, { [f]: { not: null } }] });

  it("a field-level `not` / `notIn` on a nullable column also matches NULL (ticket 87's two controls, red before the fix)", () => {
    expect(tn.args("AuditLog", "findMany", { where: { userName: { not: "Plain" } } })).toEqual({ where: { AND: [orNull("userName", { not: "Plain" })] } });
    expect(tn.args("AuditLog", "findMany", { where: { userName: { not: { contains: "m" } } } })).toEqual({ where: { AND: [orNull("userName", { not: { contains: "m" } })] } });
    expect(tn.args("AuditLog", "count", { where: { action: "a", userName: { notIn: ["x"] } } })).toEqual({ where: { action: "a", AND: [orNull("userName", { notIn: ["x"] })] } });
    // the measured nested shapes: not{in}, not{gt}, not{not} match null on MongoDB; not{notIn} does not
    expect(tn.args("AuditLog", "findMany", { where: { userName: { not: { in: ["x"] } } } })).toEqual({ where: { AND: [orNull("userName", { not: { in: ["x"] } })] } });
    expect(tn.args("AuditLog", "findMany", { where: { userName: { not: { not: "x" } } } })).toEqual({ where: { AND: [orNull("userName", { not: { not: "x" } })] } });
    expect(tn.args("AuditLog", "findMany", { where: { userName: { not: { notIn: ["x"] } } } })).toEqual({ where: { userName: { not: { notIn: ["x"] } } } });
    // `not` beside a positive operator: null fails the positive one, so nothing to add outside a negation
    expect(tn.args("AuditLog", "findMany", { where: { userName: { not: "x", startsWith: "A" } } })).toEqual({ where: { userName: { not: "x", startsWith: "A" } } });
  });

  it("a where-level NOT over a nullable leaf sees FALSE for null, not NULL", () => {
    expect(tn.args("AuditLog", "findMany", { where: { NOT: { userName: "Plain" } } })).toEqual({ where: { NOT: { AND: [andSet("userName", "Plain")] } } });
    expect(tn.args("AuditLog", "findMany", { where: { NOT: [{ userName: { in: ["a", "b"] } }] } })).toEqual({ where: { NOT: [{ AND: [andSet("userName", { in: ["a", "b"] })] }] } });
    expect(tn.args("AuditLog", "findMany", { where: { NOT: { OR: [{ userName: "a" }, { action: "b" }] } } })).toEqual({
      where: { NOT: { OR: [{ AND: [andSet("userName", "a")] }, { action: "b" }] } },
    });
    // lt on MongoDB MATCHES null (BSON order puts null first), so under NOT it is an OR-null leaf
    expect(tn.args("AuditLog", "findMany", { where: { NOT: { userName: { lt: "Z" } } } })).toEqual({ where: { NOT: { AND: [orNull("userName", { lt: "Z" })] } } });
  });

  it("the census's one at-risk site: listAssignableUtilityAdmins' NOT over User.utilityCompanyId", () => {
    const out = tn.args("User", "findMany", { where: { NOT: { OR: [{ utilityCompanyId: "u1" }, { utilityCompanyIds: { has: "u1" } }] } } }) as { where: unknown };
    expect(out.where).toEqual({
      NOT: { OR: [{ AND: [andSet("utilityCompanyId", "u1")] }, { AND: [{ utilityCompanyLinks: { some: { utilityCompanyId: "u1" } } }] }] },
    });
  });

  it("relation filters: some/none reset the context (an EXISTS); every and isNot are negations; is inherits", () => {
    expect(tn.args("Building", "findMany", { where: { logs: { some: { userName: { not: "x" } } } } })).toEqual({ where: { logs: { some: { AND: [orNull("userName", { not: "x" })] } } } });
    expect(tn.args("Building", "findMany", { where: { logs: { none: { userName: "x" } } } })).toEqual({ where: { logs: { none: { userName: "x" } } } });
    expect(tn.args("Building", "findMany", { where: { logs: { every: { userName: "x" } } } })).toEqual({ where: { logs: { every: { AND: [andSet("userName", "x")] } } } });
    expect(tn.args("AuditLog", "findMany", { where: { building: { isNot: { code: "x" } } } })).toEqual({ where: { building: { isNot: { AND: [andSet("code", "x")] } } } });
    expect(tn.args("AuditLog", "findMany", { where: { NOT: { building: { is: { code: "x" } } } } })).toEqual({ where: { NOT: { building: { is: { AND: [andSet("code", "x")] } } } } });
    expect(tn.args("AuditLog", "findMany", { where: { NOT: { building: { code: "x" } } } })).toEqual({ where: { NOT: { building: { AND: [andSet("code", "x")] } } } });
    expect(tn.args("Building", "findMany", { where: { NOT: { logs: { some: { userName: "x" } } } } })).toEqual({ where: { NOT: { logs: { some: { userName: "x" } } } } });
  });

  it("PR #80 review: an `undefined` value is Prisma's \"no filter\" and is never rewritten into one", () => {
    // measured by the review on both engines: raw PostgreSQL agreed with MongoDB, the rewrite did not
    const same = (model: string, a: Record<string, unknown>) => expect(tn.args(model, "findMany", a)).toEqual(a);
    same("AuditLog", { where: { NOT: { userName: undefined } } });
    same("AuditLog", { where: { NOT: { userName: { equals: undefined } } } });
    same("AuditLog", { where: { userName: { not: undefined } } });
    same("Building", { where: { logs: { every: { userName: undefined } } } });
    same("AuditLog", { where: { building: { isNot: { code: undefined } } } });
    // an undefined operator beside a real one is dropped from the judgement, not from the filter
    expect(tn.args("AuditLog", "findMany", { where: { userName: { not: "x", equals: undefined } } })).toEqual({
      where: { AND: [{ OR: [{ userName: { not: "x", equals: undefined } }, { userName: null }] }] },
    });
  });

  it("left exactly as written: required columns, null tests, positive leaves outside a negation, Json, lists, cursors", () => {
    const same = (model: string, a: Record<string, unknown>) => expect(tn.args(model, "findMany", a)).toEqual(a);
    same("AuditLog", { where: { action: { not: "x" } } });
    same("AuditLog", { where: { NOT: { action: "x" } } });
    same("AuditLog", { where: { userName: { not: null } } });
    same("AuditLog", { where: { userName: null } });
    same("AuditLog", { where: { NOT: { userName: null } } });
    same("AuditLog", { where: { NOT: { userName: { equals: null } } } });
    same("AuditLog", { where: { userName: "x" } });
    same("AuditLog", { where: { NOT: { meta: { equals: { a: 1 } } } } });
    same("AuditLog", { where: { NOT: { tags: { has: "x" } } } });
    same("AuditLog", { cursor: { id: "a" }, where: { action: "b" } });
    // ticket 95: gt/gte FAIL on MongoDB's null too (measured), so a positive one stays as written
    same("AuditLog", { where: { userName: { gt: "A" } } });
    same("AuditLog", { where: { userName: { gte: "A" } } });
    // a closed range: null fails the gte half on MongoDB, so the leaf already drops null on both
    same("AuditLog", { where: { userName: { gte: "A", lt: "Z" } } });
    same("AuditLog", { where: { action: { lt: "Z" } } });
    // `not: null` beside lt is the explicit "is set" guard: null fails it on both engines
    same("AuditLog", { where: { userName: { not: null, lt: "Z" } } });
    same("AuditLog", { where: { userName: { lt: undefined } } });
    same("AuditLog", { where: { userName: { lt: undefined, gte: undefined } } });
  });
});

/*
 * TICKET 95: A POSITIVE `lt`/`lte` ON A NULLABLE COLUMN MATCHES NULL, AS IT DOES ON MONGODB.
 *
 * Owner, 6 Dec (taken on the recommendation): PostgreSQL REPRODUCES MongoDB. Prisma's MongoDB
 * connector sends `$expr: { $and: [{ $lt: ["$f", x] }, { $ne: ["$f", "$$REMOVE"] }] }`; inside `$expr`
 * BSON order puts null below every value, so an explicit null passes lt/lte (an ABSENT field is
 * excluded by the `$ne` arm, and absent == null by the 5 Dec ruling only on a backfilled fixture).
 * gt/gte never match null. Measured: scripts/m2/probe-not-on-nullable.ts, the `t95` shapes.
 */
describe("ticket 95: a positive lt/lte on a nullable column matches NULL the way MongoDB does", () => {
  const r = (name: string, type = "String") => ({ name, kind: "scalar", type, isList: false, isRequired: true });
  const n = (name: string, type = "String") => ({ name, kind: "scalar", type, isList: false, isRequired: false });
  const N_MODELS: DmmfModel[] = [
    ...MODELS,
    { name: "AuditLog", fields: [r("id"), r("action"), n("userName"), n("at", "DateTime"), n("score", "Float"), n("buildingId"), o("building", "Building", false)] },
    { name: "Building", fields: [r("id"), r("name"), n("code"), n("endsOn", "DateTime"), o("logs", "AuditLog", true)] },
  ];
  const tn = buildTranslator(N_MODELS, [...MONGO, { name: "AuditLog", fields: [] }, { name: "Building", fields: [] }]);
  const orNull = (f: string, v: unknown) => ({ OR: [{ [f]: v }, { [f]: null }] });
  const D = new Date("2027-01-01T00:00:00.000Z");

  it("a positive lt / lte on a nullable String, DateTime or Float column also matches NULL", () => {
    expect(tn.args("AuditLog", "findMany", { where: { userName: { lt: "Z" } } })).toEqual({ where: { AND: [orNull("userName", { lt: "Z" })] } });
    expect(tn.args("AuditLog", "findMany", { where: { userName: { lte: "Z" } } })).toEqual({ where: { AND: [orNull("userName", { lte: "Z" })] } });
    expect(tn.args("AuditLog", "findMany", { where: { at: { lt: D } } })).toEqual({ where: { AND: [orNull("at", { lt: D })] } });
    expect(tn.args("AuditLog", "count", { where: { action: "a", score: { lte: 10 } } })).toEqual({ where: { action: "a", AND: [orNull("score", { lte: 10 })] } });
    // an undefined lower bound is "no filter": the range is open-ended, so null matches
    expect(tn.args("AuditLog", "findMany", { where: { at: { gte: undefined, lte: D } } })).toEqual({ where: { AND: [orNull("at", { gte: undefined, lte: D })] } });
    // under OR, and under some (an EXISTS, not a negation)
    expect(tn.args("AuditLog", "findMany", { where: { OR: [{ at: { lt: D } }, { action: "x" }] } })).toEqual({ where: { OR: [{ AND: [orNull("at", { lt: D })] }, { action: "x" }] } });
    expect(tn.args("Building", "findMany", { where: { logs: { some: { at: { lt: D } } } } })).toEqual({ where: { logs: { some: { AND: [orNull("at", { lt: D })] } } } });
    expect(tn.args("AuditLog", "findMany", { where: { building: { is: { endsOn: { lte: D } } } } })).toEqual({ where: { building: { is: { AND: [orNull("endsOn", { lte: D })] } } } });
  });

  it("closes ticket 93's carried noneLt: lt under none is an EXISTS over a leaf that matches null", () => {
    expect(tn.args("Building", "findMany", { where: { logs: { none: { at: { lt: D } } } } })).toEqual({ where: { logs: { none: { AND: [orNull("at", { lt: D })] } } } });
  });

  it("composes with ticket 93's negation contexts: NOT/every/isNot over lt see FALSE for null", () => {
    expect(tn.args("Building", "findMany", { where: { logs: { every: { at: { lt: D } } } } })).toEqual({ where: { logs: { every: { AND: [orNull("at", { lt: D })] } } } });
    expect(tn.args("AuditLog", "findMany", { where: { building: { isNot: { endsOn: { lt: D } } } } })).toEqual({ where: { building: { isNot: { AND: [orNull("endsOn", { lt: D })] } } } });
    // not{lt}: null satisfies lt, so it fails not{lt} - as before ticket 95 the leaf is left alone
    expect(tn.args("AuditLog", "findMany", { where: { at: { not: { lt: D } } } })).toEqual({ where: { at: { not: { lt: D } } } });
    // lt beside a negation: both hold for null on MongoDB
    expect(tn.args("AuditLog", "findMany", { where: { userName: { lt: "Z", not: "P" } } })).toEqual({ where: { AND: [orNull("userName", { lt: "Z", not: "P" })] } });
  });
});
