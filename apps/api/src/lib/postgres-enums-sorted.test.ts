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

describe("ticket 57: every PostgreSQL enum is declared in code-unit order", () => {
  const text = fs.readFileSync(PG_SCHEMA, "utf8");
  const decls = enumsFromSchemaText(text);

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
