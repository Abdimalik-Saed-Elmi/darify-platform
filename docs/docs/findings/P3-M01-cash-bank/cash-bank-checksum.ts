/*
 * #205 (P3 M01, cash and bank core) - THE PER-TABLE MONEY CHECKSUM, built on the F3 helper
 * (apps/api/scripts/p2/write-comparator/money-checksum.ts), for the seven tables the slice's writes touch:
 *   Account (balance, openingBalance), AccountTransaction (amount, balanceAfter), BankDeposit (amount),
 *   JournalEntry (totalAmount), JournalLine (credit, debit)   - the helper's map, unchanged;
 *   PaymentMethod, LedgerAccount                               - no money column in the register (ADR-056), so they
 *     enter as KEY-ONLY tables (a supplementary map entry with no columns): every row's line is its key.
 * Each line is prefixed with the row's NAMES, never an id (the ids differ by design, ADR-055), computed INSIDE each
 * database for PostgreSQL (psql -tAc, the helper's moneyChecksumSql) and over MongoDB's own documents (the helper's
 * moneyChecksumLine), sorted bytewise, one `<sha256> <rows>` per table.
 *
 *   npx ts-node --transpile-only <this file> --mongo=<url> --db=<name> --pg-db=<name> [--out=<file>]
 *
 * Prints (and writes to --out) { tables: { <T>: { postgres, mongo, equal } }, postgres, mongo, equal }, where the two
 * top-level shas are each one sha256 over the seven lines "<T> <sha> <rows>" (what ruled-writes.ts reads). THE VERDICT
 * IS THE EXIT CODE: 0 every table equal, 1 a table differs, 2 cannot answer.
 */
import { execFileSync } from "child_process";
import crypto from "crypto";
import path from "path";
import { createRequire } from "module";
import {
  MONEY_CHECKSUM_TABLES,
  checksumOfLines,
  moneyChecksumLine,
  moneyChecksumSql,
  type MoneyChecksumTable,
} from "../../../../apps/api/scripts/p2/write-comparator/money-checksum";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const MONGO = arg("mongo") ?? "";
const DB = arg("db") ?? "p202_mongo";
const PG_DB = arg("pg-db") ?? "";
const OUT = arg("out");
/** With --lines=<dir>, each table's lines on each side are written there (<T>.postgres.txt, <T>.mongo.txt), sorted, to say WHICH row differs. */
const LINES = arg("lines");
const API = path.resolve(__dirname, "../../../../apps/api");
const cannot = (m: string): never => {
  process.stderr.write(`cash-bank-checksum: CANNOT ANSWER: ${m}\n`);
  process.exit(2);
};
if (!MONGO || !PG_DB) cannot("--mongo and --pg-db are required");

export const TABLES = ["Account", "AccountTransaction", "PaymentMethod", "BankDeposit", "LedgerAccount", "JournalEntry", "JournalLine"] as const;
export const MAP: Record<string, MoneyChecksumTable> = {
  ...MONEY_CHECKSUM_TABLES,
  PaymentMethod: { model: "PaymentMethod", collection: "PaymentMethod", table: "payment_method", columns: [] },
  LedgerAccount: { model: "LedgerAccount", collection: "LedgerAccount", table: "ledger_account", columns: [] },
};

const ms = (sql: string) => `round(extract(epoch from ${sql})*1000)::bigint`;
type Doc = Record<string, unknown>;
type Lookups = { account: Map<string, Doc>; ledger: Map<string, Doc>; entry: Map<string, Doc> };
const id = (v: unknown) => (v == null ? null : String(v));
const t = (d: unknown) => (d instanceof Date ? d.getTime() : d == null ? null : new Date(String(d)).getTime());

/** Per table: the PostgreSQL key expressions (over `t` and the FROM's joins) and the same values read from a MongoDB document. */
const KEYS: Record<(typeof TABLES)[number], { from?: string; sql: string[]; mongo: (d: Doc, l: Lookups) => unknown[] }> = {
  Account: {
    sql: ["t.name", "t.code", "t.type", ms("t.opening_date"), "t.is_active", "t.is_deleted", "t.book_ref", "t.bank_name", "t.account_number", "t.description"],
    mongo: (d) => [d.name, d.code, d.type, t(d.openingDate), d.isActive, d.isDeleted, d.bookRef, d.bankName, d.accountNumber, d.description],
  },
  AccountTransaction: {
    from: "JOIN account a ON a.id = t.account_id",
    // No createdAt: a Transfer's rows take the database clock (an Opening Balance's is its opening date).
    sql: ["a.name", "t.type", "t.reference_type", "t.description"],
    mongo: (d, l) => [l.account.get(id(d.accountId)!)?.name, d.type, d.referenceType, d.description],
  },
  PaymentMethod: {
    sql: ["t.name", "t.description", "t.is_active", "t.is_deleted"],
    mongo: (d) => [d.name, d.description, d.isActive, d.isDeleted],
  },
  BankDeposit: {
    from: "LEFT JOIN account f ON f.id = t.from_account_id JOIN account o ON o.id = t.to_account_id",
    sql: ["f.name", "o.name", "t.reference_number", ms("t.deposited_at"), "t.notes", "t.is_deleted"],
    mongo: (d, l) => [d.fromAccountId ? l.account.get(id(d.fromAccountId)!)?.name : null, l.account.get(id(d.toAccountId)!)?.name, d.referenceNumber, t(d.depositedAt), d.notes, d.isDeleted],
  },
  LedgerAccount: {
    from: "LEFT JOIN account a ON a.id = t.cash_and_bank_account_id",
    sql: ["t.kind", "t.name", "t.code", "t.system_key", "a.name", "t.is_built_in", "t.is_active", "t.book_ref"],
    mongo: (d, l) => [d.kind, d.name, d.code, d.systemKey, d.cashAndBankAccountId ? l.account.get(id(d.cashAndBankAccountId)!)?.name ?? null : null, d.isBuiltIn, d.isActive, d.bookRef],
  },
  JournalEntry: {
    from: "LEFT JOIN journal_entry r ON r.id = t.reversal_of_id",
    sql: ["t.source_type", ms("t.date"), "t.memo", "t.number", "t.is_manual", ms("t.reversed_at"), "t.reason", "t.book_ref", "r.memo"],
    mongo: (d, l) => [d.sourceType, t(d.date), d.memo, d.number, d.isManual, t(d.reversedAt), d.reason, d.bookRef, d.reversalOfId ? l.entry.get(id(d.reversalOfId)!)?.memo ?? null : null],
  },
  JournalLine: {
    from: "JOIN journal_entry e ON e.id = t.journal_entry_id JOIN ledger_account g ON g.id = t.ledger_account_id",
    sql: ["e.source_type", ms("e.date"), "e.memo", ms("e.reversed_at"), "g.name", "t.position", ms("t.date"), "t.memo", "t.fund_ref", "t.book_ref"],
    mongo: (d, l) => {
      const e = l.entry.get(id(d.journalEntryId)!) ?? {};
      return [e.sourceType, t(e.date), e.memo, t(e.reversedAt), l.ledger.get(id(d.ledgerAccountId)!)?.name, d.position, t(d.date), d.memo, d.fundRef, d.bookRef];
    },
  },
};

function pg(sql: string): string {
  return execFileSync("docker", ["exec", "sukaan-pg", "psql", "-U", "sukaan", "-d", PG_DB, "-v", "ON_ERROR_STOP=1", "-tAc", sql], { encoding: "utf8" }).replace(/\r/g, "").trim();
}

async function main() {
  const { MongoClient } = createRequire(path.join(API, "package.json"))("mongodb") as typeof import("mongodb");
  const client = await MongoClient.connect(MONGO);
  const db = client.db(DB);
  const all = async (c: string) => (await db.collection(c).find({}).toArray()) as unknown as Doc[];
  const docs: Record<string, Doc[]> = {};
  for (const T of TABLES) docs[T] = await all(MAP[T].collection);
  await client.close();
  const byId = (rows: Doc[]) => new Map(rows.map((r) => [String(r._id), r]));
  const l: Lookups = { account: byId(docs.Account), ledger: byId(docs.LedgerAccount), entry: byId(docs.JournalEntry) };
  const tables: Record<string, { postgres: string; mongo: string; equal: boolean }> = {};
  for (const T of TABLES) {
    const k = KEYS[T];
    const postgres = pg(moneyChecksumSql(T, { key: k.sql, from: k.from }, MAP));
    const mongo = checksumOfLines(docs[T].map((d) => moneyChecksumLine(T, d, k.mongo(d, l).map((v) => (v === undefined ? null : v)), MAP)));
    tables[T] = { postgres, mongo, equal: Boolean(postgres) && postgres === mongo };
    if (LINES) {
      const fs = require("fs") as typeof import("fs");
      fs.mkdirSync(LINES, { recursive: true });
      const linesSql = moneyChecksumSql(T, { key: k.sql, from: k.from }, MAP).replace(/^SELECT .*? FROM \(/, "SELECT l FROM (") + " ORDER BY convert_to(l,'UTF8')";
      fs.writeFileSync(path.join(LINES, `${T}.postgres.txt`), pg(linesSql) + "\n");
      const ml = docs[T].map((d) => moneyChecksumLine(T, d, k.mongo(d, l).map((v) => (v === undefined ? null : v)), MAP));
      fs.writeFileSync(path.join(LINES, `${T}.mongo.txt`), [...ml].sort((a, b) => Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"))).join("\n") + "\n");
    }
  }
  const over = (side: "postgres" | "mongo") => crypto.createHash("sha256").update(TABLES.map((T) => `${T} ${tables[T][side]}\n`).join(""), "utf8").digest("hex");
  const equal = TABLES.every((T) => tables[T].equal);
  const out = JSON.stringify({ tables, postgres: over("postgres"), mongo: over("mongo"), equal }) + "\n";
  if (OUT) require("fs").writeFileSync(OUT, out);
  process.stdout.write(out);
  process.exit(equal ? 0 : 1);
}
main().catch((e) => cannot((e as Error).stack ?? String(e)));
