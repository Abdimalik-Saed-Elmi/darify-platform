import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

/*
 * Ticket 57. EVERY ENUM IN schema.postgres.prisma IS DECLARED IN CODE-UNIT ORDER.
 *
 * PostgreSQL sorts an enum column by DECLARATION order; MongoDB sorts the same stored string by
 * BINARY order. Lane 47 caught it live: `UtilityType` declared ELECTRICITY, WATER, WASTE came back
 * WATER-before-WASTE on PostgreSQL and WASTE-before-WATER on MongoDB. Declaring every value in
 * code-unit order of the value the database STORES (the @map string where there is one) makes every
 * `orderBy` on an enum field sort as MongoDB does, without touching a call site.
 *
 * The oracle is the schema text itself. The Mongo schema (schema.prisma) is not checked: MongoDB
 * stores enums as strings and its declaration order sorts nothing; the app imports its enums from
 * the Mongo client, which this ticket leaves alone.
 */

const API = path.resolve(__dirname, "..", "..");
const PG_SCHEMA = path.join(API, "prisma", "schema.postgres.prisma");

type EnumDecl = { name: string; stored: string[] };

/** Every `enum X { ... }` block, each value reduced to the string the database stores. */
function enumsFromSchemaText(text: string): EnumDecl[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: EnumDecl[] = [];
  for (let i = 0; i < lines.length; i++) {
    const head = /^enum (\w+) \{\s*$/.exec(lines[i]);
    if (!head) continue;
    const stored: string[] = [];
    for (i++; i < lines.length && !/^\}/.test(lines[i]); i++) {
      const l = lines[i].trim();
      if (l === "" || l.startsWith("//") || l.startsWith("@@")) continue;
      const mapped = /@map\("([^"]*)"\)/.exec(l);
      stored.push(mapped ? mapped[1] : l.split(/\s+/)[0]);
    }
    out.push({ name: head[1], stored });
  }
  return out;
}

/** JavaScript's `<` on strings is UTF-16 code-unit order - MongoDB's simple-collation order for these ASCII values. */
const codeUnitSorted = (xs: string[]) => [...xs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

/** The enums declared out of order, each with the order it should have. */
function unsortedEnums(decls: EnumDecl[]): { name: string; declared: string[]; expected: string[] }[] {
  return decls
    .map((d) => ({ name: d.name, declared: d.stored, expected: codeUnitSorted(d.stored) }))
    .filter((d) => d.declared.some((v, k) => v !== d.expected[k]));
}

/*
 * THE DDL ARM (PR #39's review). The database is built from the baseline DDL, not the schema text,
 * so the order that actually sorts is the CREATE TYPE order. A schema re-sorted without the DDL being
 * regenerated (or the reverse) would pass a schema-only gate and still sort by the old declaration.
 */
const PG_BASELINE = path.join(API, "prisma", "migrations-postgres", "0001_prisma_baseline.sql");

/** Every `CREATE TYPE "X" AS ENUM ('a', 'b', ...);` statement, values in the order the DDL declares. */
function enumsFromDdlText(sql: string): EnumDecl[] {
  return [...sql.matchAll(/^CREATE TYPE "(\w+)" AS ENUM \(([^)]*)\);/gm)].map((m) => ({
    name: m[1],
    stored: [...m[2].matchAll(/'((?:[^']|'')*)'/g)].map((v) => v[1].replace(/''/g, "'")),
  }));
}

describe("ticket 57: every PostgreSQL enum is declared in code-unit order", () => {
  const text = fs.readFileSync(PG_SCHEMA, "utf8");
  const decls = enumsFromSchemaText(text);
  const ddl = fs.readFileSync(PG_BASELINE, "utf8");
  const ddlDecls = enumsFromDdlText(ddl);

  it("THE DDL: every CREATE TYPE ... AS ENUM in 0001_prisma_baseline.sql is sorted, and carries exactly the schema enum's values", () => {
    expect((ddl.match(/^CREATE TYPE /gm) ?? []).length, "a CREATE TYPE the parser did not read").toBe(ddlDecls.length);
    expect(ddlDecls.map((d) => d.name).sort()).toEqual(decls.map((d) => d.name).sort());
    const schema = new Map(decls.map((d) => [d.name, d.stored]));
    const report = [
      ...unsortedEnums(ddlDecls).map((b) => `CREATE TYPE "${b.name}" declares [${b.declared.join(", ")}], code-unit order is [${b.expected.join(", ")}]`),
      ...ddlDecls
        .filter((d) => JSON.stringify(codeUnitSorted(d.stored)) !== JSON.stringify(codeUnitSorted(schema.get(d.name) ?? [])))
        .map((d) => `CREATE TYPE "${d.name}" values [${d.stored.join(", ")}] are not the schema's [${(schema.get(d.name) ?? []).join(", ")}]`),
    ];
    expect(report, report.join("\n")).toEqual([]);
  });

  it("the DDL check is not vacuous: an unsorted CREATE TYPE is caught by name", () => {
    const fixture = `-- CreateEnum\r\nCREATE TYPE "UtilityType" AS ENUM ('ELECTRICITY', 'WATER', 'WASTE');\r\nCREATE TYPE "Fine" AS ENUM ('A', 'B');\r\n`;
    const parsed = enumsFromDdlText(fixture);
    expect(parsed).toEqual([
      { name: "UtilityType", stored: ["ELECTRICITY", "WATER", "WASTE"] },
      { name: "Fine", stored: ["A", "B"] },
    ]);
    expect(unsortedEnums(parsed).map((b) => b.name)).toEqual(["UtilityType"]);
  });

  it("the parser saw every enum block in the file, each with values (a gate that reads nothing passes)", () => {
    const blocks = (text.match(/^enum \w+ \{/gm) ?? []).length;
    expect(blocks).toBeGreaterThan(0);
    expect(decls.length).toBe(blocks);
    for (const d of decls) expect(d.stored.length, `enum ${d.name} parsed no values`).toBeGreaterThan(0);
  });

  it("every value is ASCII, so code-unit order IS MongoDB's binary (UTF-8 byte) order", () => {
    for (const d of decls) for (const v of d.stored) expect(/^[\x20-\x7e]+$/.test(v), `enum ${d.name} value ${v}`).toBe(true);
  });

  it("EVERY enum is declared sorted (the failure names the enum and the order it should have)", () => {
    const bad = unsortedEnums(decls);
    const report = bad.map((b) => `enum ${b.name} declared [${b.declared.join(", ")}], code-unit order is [${b.expected.join(", ")}]`);
    expect(report, report.join("\n")).toEqual([]);
  });

  it("the check is not vacuous: an unsorted enum, a @map out of order, and case order are each caught", () => {
    const fixture = [
      "enum UtilityType {",
      "  ELECTRICITY",
      "  WATER",
      "  WASTE",
      "}",
      "enum Mapped {",
      '  A_FIRST @map("z_last")',
      '  Z_LAST  @map("a_first")',
      "}",
      "enum Cased {",
      "  plan",
      "  PLAN",
      "}",
      "enum Fine {",
      "  /// a comment is not a value",
      "  ADD_ON",
      "  add_on",
      "}",
    ].join("\r\n");
    expect(unsortedEnums(enumsFromSchemaText(fixture)).map((b) => b.name)).toEqual(["UtilityType", "Mapped", "Cased"]);
  });
});
