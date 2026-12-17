import crypto from "crypto";
import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  checksumOfLines,
  deriveMoneyChecksumMap,
  MONEY_CHECKSUM_TABLES,
  moneyChecksumLine,
  moneyChecksumOfDocuments,
  moneyChecksumSql,
  parsePrismaModels,
  pgFloat8Text,
  type MoneyChecksumTable,
} from "./money-checksum";

const API = path.resolve(__dirname, "..", "..", "..");
const read = (p: string) => fs.readFileSync(p, "utf8");
const VERDICTS = JSON.parse(read(path.resolve(API, "..", "..", "docs", "scripts", "money-verdicts", "verdicts.json")));
const MONGO = read(path.join(API, "prisma", "schema.prisma"));
const POSTGRES = read(path.join(API, "prisma", "schema.postgres.prisma"));

describe("the money checksum map (Phase 3 F3)", () => {
  it("is exactly what the money-verdicts register and the two schemas derive - edit the register, not the map", () => {
    const derived = deriveMoneyChecksumMap(VERDICTS, MONGO, POSTGRES);
    expect(MONEY_CHECKSUM_TABLES, `re-derived map:\n${JSON.stringify(derived, null, 2)}`).toEqual(derived);
  });

  it("holds every MONEY, RATE, BASIS_POINTS and SPLIT field of the register, and no QUANTITY or GEO one", () => {
    const inMap = new Set(Object.values(MONEY_CHECKSUM_TABLES).flatMap((t) => t.columns.map((c) => `${t.model}.${c.field}`)));
    for (const [key, v] of Object.entries(VERDICTS.verdicts as Record<string, { verdict: string }>)) {
      if (["MONEY", "RATE", "BASIS_POINTS", "SPLIT"].includes(v.verdict)) expect(inMap.has(key), key).toBe(true);
      if (["QUANTITY", "GEO"].includes(v.verdict)) expect(inMap.has(key), key).toBe(false);
    }
  });

  it("names each table and column as each schema maps it, and keeps a SPLIT field's discriminator beside it", () => {
    const invoice = MONEY_CHECKSUM_TABLES.Invoice;
    expect(invoice.table).toBe("invoice");
    expect(invoice.columns.find((c) => c.field === "totalAmount")).toEqual({ field: "totalAmount", mongoField: "totalAmount", column: "total_amount", verdict: "MONEY" });
    expect(invoice.columns.find((c) => c.field === "balance")?.column).toBe("balance");
    const lease = MONEY_CHECKSUM_TABLES.Lease.columns.map((c) => `${c.field}:${c.verdict}`);
    expect(lease.indexOf("discountType:SPLIT_DISCRIMINATOR")).toBe(lease.indexOf("discountAmount:SPLIT") + 1);
    expect(MONEY_CHECKSUM_TABLES.RentalProfile.table).toBe("pm_rental_profiles");
    // Cash and bank and the books are in it: every money slice's proof b names them (plan 02 §3).
    for (const m of ["Account", "AccountTransaction", "JournalEntry", "JournalLine", "FinancialPayment", "OwnerLedgerTransaction"]) expect(MONEY_CHECKSUM_TABLES[m], m).toBeDefined();
  });

  it("refuses a register field a schema does not have, rather than checksum a column that is not there", () => {
    const planted = { verdicts: { ...VERDICTS.verdicts, "Invoice.notAColumn": { verdict: "MONEY" } } };
    expect(() => deriveMoneyChecksumMap(planted, MONGO, POSTGRES)).toThrow(/Invoice\.notAColumn is in the register but not in schema\.prisma/);
  });

  it("parses @@map and @map, and leaves a field without @map under its own name", () => {
    const m = parsePrismaModels(`model Foo {\n  id String @id @map("_id")\n  amount Float // money\n  paidAmount Float @map("paid_amount")\n  @@index([amount])\n  @@map("foo_table")\n}\n`).get("Foo")!;
    expect(m.dbName).toBe("foo_table");
    expect([...m.fields]).toEqual([["id", "_id"], ["amount", "amount"], ["paidAmount", "paid_amount"]]);
  });
});

describe("the money checksum (as-run.sh's money_checksum, generalised)", () => {
  const T: Record<string, MoneyChecksumTable> = {
    Thing: {
      model: "Thing",
      collection: "Thing",
      table: "thing",
      columns: [
        { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" },
        { field: "discountValue", mongoField: "discountValue", column: "discount_value", verdict: "SPLIT" },
        { field: "discountType", mongoField: "discountType", column: "discount_type", verdict: "SPLIT_DISCRIMINATOR" },
      ],
    },
  };

  it("builds the PostgreSQL query: the database's own text, 'null' for null, lines sorted bytewise, sha256 and the count", () => {
    expect(moneyChecksumSql("Thing", {}, T)).toBe(
      "SELECT encode(sha256(convert_to(coalesce(string_agg(l, E'\\n' ORDER BY convert_to(l,'UTF8')),''),'UTF8')),'hex')||' '||count(*) " +
        `FROM (SELECT coalesce(t."amount"::text,'null')||'|'||coalesce(t."discount_value"::text,'null')||'|'||coalesce(t."discount_type"::text,'null') AS l FROM "thing" t) x`,
    );
    expect(moneyChecksumSql("Thing", { key: ["c.name"], from: "JOIN company c ON c.id = t.company_id", where: "t.is_deleted = false" }, T)).toContain(
      `SELECT coalesce((c.name)::text,'null')||'|'||coalesce(t."amount"::text`,
    );
    expect(moneyChecksumSql("Thing", { key: ["c.name"], from: "JOIN company c ON c.id = t.company_id", where: "t.is_deleted = false" }, T)).toContain(
      `FROM "thing" t JOIN company c ON c.id = t.company_id WHERE t.is_deleted = false) x`,
    );
  });

  it("is the same over the same rows in any order, and a null and an absent field read alike", () => {
    const a = moneyChecksumOfDocuments("Thing", [{ amount: 10.5, discountValue: null, discountType: "NONE" }, { amount: 0.1, discountValue: 5, discountType: "FIXED" }], T);
    const b = moneyChecksumOfDocuments("Thing", [{ amount: 0.1, discountValue: 5, discountType: "FIXED" }, { amount: 10.5, discountType: "NONE" }], T);
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64} 2$/);
    expect(moneyChecksumLine("Thing", { amount: 10.5, discountType: "NONE" }, [], T)).toBe("10.5|null|NONE");
    expect(moneyChecksumLine("Thing", { amount: 10.5, discountType: "NONE" }, ["Acme", null], T)).toBe("Acme|null|10.5|null|NONE");
  });

  it("is seen red by one cent, by a changed discriminator, and by a row more", () => {
    const rows = [{ amount: 10.5, discountValue: 5, discountType: "FIXED" }];
    const base = moneyChecksumOfDocuments("Thing", rows, T);
    expect(moneyChecksumOfDocuments("Thing", [{ ...rows[0], amount: 10.51 }], T)).not.toBe(base);
    expect(moneyChecksumOfDocuments("Thing", [{ ...rows[0], discountType: "PERCENTAGE" }], T)).not.toBe(base);
    expect(moneyChecksumOfDocuments("Thing", [...rows, ...rows], T)).not.toBe(base);
  });

  it("sorts as PostgreSQL's convert_to(l,'UTF8') sorts: by UTF-8 bytes, not by UTF-16 code units", () => {
    // U+FF5E (3 UTF-8 bytes, ef bd 9e) and U+1F600 (4 bytes, f0 9f 98 80): bytewise U+FF5E first; UTF-16 puts the surrogate (d83d) first.
    const lines = ["\u{1F600}", "\uFF5E"];
    const expected = `${crypto.createHash("sha256").update("\uFF5E\n\u{1F600}", "utf8").digest("hex")} 2`;
    expect(checksumOfLines(lines)).toBe(expected);
  });

  it("writes a number as PostgreSQL's float8 text does: exponent form below 1e-4 and from 1e15, and -0", () => {
    const cases: [number, string][] = [
      [0, "0"],
      [-0, "-0"],
      [550, "550"],
      [0.1, "0.1"],
      [1234.56, "1234.56"],
      [-12.5, "-12.5"],
      [0.0001, "0.0001"],
      [0.00005, "5e-05"],
      [1e-7, "1e-07"],
      [1.5e-10, "1.5e-10"],
      [123456789012345, "123456789012345"],
      [999999999999999.9, "999999999999999.9"],
      [1e15, "1e+15"],
      [1.25e15, "1.25e+15"],
      [-3e20, "-3e+20"],
      [1e100, "1e+100"],
      [1e-100, "1e-100"],
      [Infinity, "Infinity"],
      [-Infinity, "-Infinity"],
      [NaN, "NaN"],
    ];
    for (const [n, text] of cases) expect(pgFloat8Text(n), String(n)).toBe(text);
    // and the line uses it, so a stored 0.00005 reads as PostgreSQL's `5e-05`, not String()'s `0.00005`
    const t = MONEY_CHECKSUM_TABLES.Invoice;
    const doc = Object.fromEntries(t.columns.map((c) => [c.mongoField, 0.00005]));
    expect(moneyChecksumLine("Invoice", doc)).toBe(t.columns.map(() => "5e-05").join("|"));
  });

  it("refuses a model that is not a money table", () => {
    expect(() => moneyChecksumSql("Building")).toThrow(/Building is not a money table/);
  });
});
