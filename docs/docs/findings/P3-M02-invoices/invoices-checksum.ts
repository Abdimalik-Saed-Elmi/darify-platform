/*
 * #222 (P3 M02, invoices) - THE PER-TABLE MONEY CHECKSUM, built on the F3 helper
 * (apps/api/scripts/p2/write-comparator/money-checksum.ts) as ../P3-M01-cash-bank/cash-bank-checksum.ts is, for the tables
 * plan phase-3/02 section 3 names for M02 and the Payments a cancel must leave alone:
 *   Invoice, UtilityCharge, RentSchedule, FinancialPayment, JournalEntry, JournalLine   - the helper's map, unchanged;
 *   InvoiceReminder, DocumentNumberCounter, LedgerAccount - no money column in the register (ADR-056), so they enter as
 *     KEY-ONLY tables: every row's line is its key (the counter's last number is in its key: a number is never reissued).
 * Each line is prefixed with the row's NAMES, never an id (the ids differ by design, ADR-055). An InvoiceReminder's JSON
 * (channelResults, messages) is not in its line: jsonb's text differs from MongoDB's; the comparator's row delta holds it.
 *
 *   npx ts-node --transpile-only <this file> --mongo=<url> --db=<name> --pg-db=<name> [--out=<file>] [--lines=<dir>]
 *
 * Prints (and writes to --out) { tables: { <T>: { postgres, mongo, equal } }, postgres, mongo, equal }. THE VERDICT IS THE
 * EXIT CODE: 0 every table equal, 1 a table differs, 2 cannot answer.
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
  process.stderr.write(`invoices-checksum: CANNOT ANSWER: ${m}\n`);
  process.exit(2);
};
if (!MONGO || !PG_DB) cannot("--mongo and --pg-db are required");

export const TABLES = ["Invoice", "UtilityCharge", "RentSchedule", "FinancialPayment", "InvoiceReminder", "DocumentNumberCounter", "LedgerAccount", "JournalEntry", "JournalLine"] as const;
export const MAP: Record<string, MoneyChecksumTable> = {
  ...MONEY_CHECKSUM_TABLES,
  InvoiceReminder: { model: "InvoiceReminder", collection: "InvoiceReminder", table: "invoice_reminder", columns: [] },
  DocumentNumberCounter: { model: "DocumentNumberCounter", collection: "DocumentNumberCounter", table: "document_number_counter", columns: [] },
  LedgerAccount: { model: "LedgerAccount", collection: "LedgerAccount", table: "ledger_account", columns: [] },
};

const ms = (sql: string) => `round(extract(epoch from ${sql})*1000)::bigint`;
type Doc = Record<string, unknown>;
type Lookups = Record<"ledger" | "entry" | "invoice" | "unit" | "lease" | "tenant" | "user", Map<string, Doc>>;
const id = (v: unknown) => (v == null ? null : String(v));
const t = (d: unknown) => (d instanceof Date ? d.getTime() : d == null ? null : new Date(String(d)).getTime());
const of = (m: Map<string, Doc>, v: unknown, field: string) => (v == null ? null : m.get(String(v))?.[field] ?? null);

/** Per table: the PostgreSQL key expressions (over `t` and the FROM's joins) and the same values read from a MongoDB document. */
const KEYS: Record<(typeof TABLES)[number], { from?: string; sql: string[]; mongo: (d: Doc, l: Lookups) => unknown[] }> = {
  Invoice: {
    from: "LEFT JOIN unit u ON u.id = t.unit_id LEFT JOIN tenant n ON n.id = t.tenant_id LEFT JOIN lease e ON e.id = t.lease_id",
    sql: ["t.invoice_number", "t.status", "u.unit_number", "n.display_name", "e.contract_number", "t.includes_security_deposit", "t.rent_period", ms("t.due_date"), ms("t.period_start_date"), ms("t.period_end_date"), ms("t.invoice_date"), "t.notes", "t.allow_waafi_pay", "t.is_deleted"],
    mongo: (d, l) => [d.invoiceNumber, d.status, of(l.unit, d.unitId, "unitNumber"), of(l.tenant, d.tenantId, "displayName"), of(l.lease, d.leaseId, "contractNumber"), d.includesSecurityDeposit, d.rentPeriod, t(d.dueDate), t(d.periodStartDate), t(d.periodEndDate), t(d.invoiceDate), d.notes, d.allowWaafiPay, d.isDeleted],
  },
  UtilityCharge: {
    from: "LEFT JOIN invoice i ON i.id = t.invoice_id LEFT JOIN unit u ON u.id = t.unit_id",
    sql: ["i.invoice_number", "u.unit_number", "t.type", ms("t.period_start"), ms("t.period_end"), "t.is_deleted"],
    mongo: (d, l) => [of(l.invoice, d.invoiceId, "invoiceNumber"), of(l.unit, d.unitId, "unitNumber"), d.type, t(d.periodStart), t(d.periodEnd), d.isDeleted],
  },
  RentSchedule: {
    from: "LEFT JOIN lease e ON e.id = t.lease_id",
    sql: ["e.contract_number", "t.status", ms("t.period_start_date"), ms("t.period_end_date"), ms("t.due_date"), "t.is_deleted"],
    mongo: (d, l) => [of(l.lease, d.leaseId, "contractNumber"), d.status, t(d.periodStartDate), t(d.periodEndDate), t(d.dueDate), d.isDeleted],
  },
  FinancialPayment: {
    from: "LEFT JOIN invoice i ON i.id = t.invoice_id",
    sql: ["t.receipt_number", "i.invoice_number", "t.status", "t.payment_month", ms("t.paid_at"), "t.cancel_reason", "t.is_deleted"],
    mongo: (d, l) => [d.receiptNumber, of(l.invoice, d.invoiceId, "invoiceNumber"), d.status, d.paymentMonth, t(d.paidAt), d.cancelReason, d.isDeleted],
  },
  InvoiceReminder: {
    from: "LEFT JOIN invoice i ON i.id = t.invoice_id LEFT JOIN tenant n ON n.id = t.tenant_id LEFT JOIN \"user\" s ON s.id = t.sent_by_id",
    sql: ["i.invoice_number", "n.display_name", "s.email", "array_to_string(t.channels, ',')"],
    mongo: (d, l) => [of(l.invoice, d.invoiceId, "invoiceNumber"), of(l.tenant, d.tenantId, "displayName"), of(l.user, d.sentById, "email"), ((d.channels as string[] | undefined) ?? []).join(",")],
  },
  DocumentNumberCounter: {
    // An association's period is "<association id>:<year>": the id differs by design, so only what follows it is kept.
    sql: ["t.kind", "regexp_replace(t.period, '^[^:]*:', '')", "t.last_number"],
    mongo: (d) => [d.kind, String(d.period).replace(/^[^:]*:/, ""), d.lastNumber],
  },
  LedgerAccount: {
    sql: ["t.kind", "t.name", "t.code", "t.system_key", "t.is_built_in", "t.is_active", "t.book_ref"],
    mongo: (d) => [d.kind, d.name, d.code, d.systemKey, d.isBuiltIn, d.isActive, d.bookRef],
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
  const byId = (rows: Doc[]) => new Map(rows.map((r) => [String(r._id), r]));
  const named = { unit: byId(await all("Unit")), lease: byId(await all("Lease")), tenant: byId(await all("Tenant")), user: byId(await all("User")) };
  await client.close();
  const l: Lookups = { ledger: byId(docs.LedgerAccount), entry: byId(docs.JournalEntry), invoice: byId(docs.Invoice), ...named };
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
