/*
 * #207 (P3 M05, ownership, fee settings, assignment, handover) - THE PER-TABLE MONEY CHECKSUM, built on the F3 helper
 * (apps/api/scripts/p2/write-comparator/money-checksum.ts), for the six tables the slice's writes touch:
 *   Unit (its five rents), RentalProfile (its five rents and serviceChargeOverride), UnitFeeSettings (serviceFeeValue
 *     and its discriminator serviceFeeType)                                  - the helper's map, unchanged;
 *   Ownership, ManagementMandate, UnitEvent                                  - no Float the register calls money
 *     (ADR-056), so KEY-ONLY tables (a map entry with no columns): every row's line is its key.
 * The four fields the omit list hides from every Ownership response (ownerShare, personId, residualShareHolder,
 * ownerShareParts; src/lib/translation-added-omit.ts and FROZEN_RESPONSE_OMIT) are in Ownership's key, so a write that
 * moves one moves the checksum although no response shows it.
 *
 * MONEY INSIDE JSON. A Mandate's closedFeeTerms (the fee terms it froze when it closed, ADR-025) and a fee row's
 * additionalFees are money the helper's map leaves out, because jsonb normalises key order and spacing. They are in
 * the key here, rendered the SAME way on both sides by this file: PostgreSQL's own jsonb::text is the reference
 * (keys by length, then bytewise; ", " and ": "), and jsonbText() below renders a MongoDB value in that form. Seeing
 * the checksum red once on closedFeeTerms proves the rendering reads it; the two arms agreeing proves it renders alike.
 *
 * Each line is prefixed with the row's NAMES, never an id (the ids differ by design, ADR-055): the Unit as
 * "<building name>|<unit number>", an owner User by e-mail, a Person by name, an Ownership by its owner's e-mail and
 * start, a Mandate by its start and origin. Computed INSIDE PostgreSQL (psql -tAc, the helper's moneyChecksumSql) and
 * over MongoDB's own documents (moneyChecksumLine), sorted bytewise, one `<sha256> <rows>` per table.
 *
 *   npx ts-node --transpile-only <this file> --mongo=<url> --db=<name> --pg-db=<name> [--out=<file>] [--lines=<dir>]
 *
 * Prints (and writes to --out) { tables: { <T>: { postgres, mongo, equal } }, postgres, mongo, equal }, where the two
 * top-level shas are each one sha256 over the six lines "<T> <sha> <rows>" (what ruled-writes.ts reads). THE VERDICT IS
 * THE EXIT CODE: 0 every table equal, 1 a table differs, 2 cannot answer.
 */
import { execFileSync } from "child_process";
import crypto from "crypto";
import fs from "fs";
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
const LINES = arg("lines");
const API = path.resolve(__dirname, "../../../../apps/api");
const cannot = (m: string): never => {
  process.stderr.write(`ownership-checksum: CANNOT ANSWER: ${m}\n`);
  process.exit(2);
};

export const TABLES = ["Ownership", "UnitFeeSettings", "ManagementMandate", "UnitEvent", "Unit", "RentalProfile"] as const;
type T = (typeof TABLES)[number];
export const MAP: Record<string, MoneyChecksumTable> = {
  ...MONEY_CHECKSUM_TABLES,
  Ownership: { model: "Ownership", collection: "Ownership", table: "ownership", columns: [] },
  ManagementMandate: { model: "ManagementMandate", collection: "pm_management_mandates", table: "pm_management_mandates", columns: [] },
  UnitEvent: { model: "UnitEvent", collection: "core_unit_events", table: "core_unit_events", columns: [] },
};

/**
 * A JSON value as PostgreSQL's jsonb::text prints it: object keys ordered by length, then bytewise; ", " between items
 * and ": " after a key; numbers in their shortest round-trip text (a jsonb number keeps the text it was given, and
 * every value here was given as JSON.stringify wrote it). A MongoDB Date or ObjectId inside the JSON (none is
 * expected) is rendered as its ISO text or hex, so it can only differ from PostgreSQL's string, never hide.
 */
export function jsonbText(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (typeof v === "object" && (v as { _bsontype?: string })._bsontype === "ObjectId") return JSON.stringify(String(v));
  if (Array.isArray(v)) return `[${v.map(jsonbText).join(", ")}]`;
  if (typeof v === "object") {
    const keys = Object.keys(v as object).sort((a, b) => {
      const la = Buffer.byteLength(a), lb = Buffer.byteLength(b);
      return la !== lb ? la - lb : Buffer.compare(Buffer.from(a), Buffer.from(b));
    });
    return `{${keys.map((k) => `${JSON.stringify(k)}: ${jsonbText((v as Record<string, unknown>)[k])}`).join(", ")}}`;
  }
  return JSON.stringify(v);
}

const ms = (sql: string) => `round(extract(epoch from ${sql})*1000)::bigint`;
type Doc = Record<string, unknown>;
type Lookups = { unit: Map<string, Doc>; building: Map<string, Doc>; user: Map<string, Doc>; person: Map<string, Doc>; ownership: Map<string, Doc>; mandate: Map<string, Doc> };
const id = (v: unknown) => (v == null ? null : String(v));
const t = (d: unknown) => (d instanceof Date ? d.getTime() : d == null ? null : new Date(String(d)).getTime());
const unitName = (l: Lookups, unitId: unknown) => {
  const u = l.unit.get(id(unitId)!);
  if (!u) return null;
  const b = u.buildingId ? l.building.get(id(u.buildingId)!) : undefined;
  return `${b ? String(b.name) : ""}|${String(u.unitNumber)}`;
};
const UNIT_SQL = (alias: string) => `(SELECT coalesce(b.name,'') || '|' || u.unit_number FROM unit u LEFT JOIN building b ON b.id = u.building_id WHERE u.id = ${alias})`;
const EMAIL_SQL = (col: string) => `(SELECT x.email FROM "user" x WHERE x.id = ${col})`;
const PERSON_SQL = (col: string) => `(SELECT p.name FROM core_persons p WHERE p.id = ${col})`;
const jsonb = (col: string) => `CASE WHEN ${col} IS NULL THEN NULL ELSE ${col}::text END`;
const ownershipName = (l: Lookups, ownershipId: unknown) => {
  const o = ownershipId ? l.ownership.get(id(ownershipId)!) : undefined;
  return o ? `${String(l.user.get(id(o.ownerId)!)?.email ?? "")}@${t(o.startDate)}` : null;
};
const OWNERSHIP_SQL = (col: string) => `(SELECT x.email || '@' || ${ms("o.start_date")} FROM ownership o JOIN "user" x ON x.id = o.owner_id WHERE o.id = ${col})`;

/** Per table: the PostgreSQL key expressions (over `t`) and the same values read from a MongoDB document. */
const KEYS: Record<T, { sql: string[]; mongo: (d: Doc, l: Lookups) => unknown[] }> = {
  Ownership: {
    sql: [UNIT_SQL("t.unit_id"), EMAIL_SQL("t.owner_id"), ms("t.start_date"), ms("t.end_date"), "t.occupancy_type", "t.is_active", "t.is_deleted",
      "t.owner_share", PERSON_SQL("t.person_id"), PERSON_SQL("t.residual_share_holder"), "t.owner_share_parts"],
    mongo: (d, l) => [unitName(l, d.unitId), l.user.get(id(d.ownerId)!)?.email, t(d.startDate), t(d.endDate), d.occupancyType, d.isActive, d.isDeleted,
      d.ownerShare, d.personId ? l.person.get(id(d.personId)!)?.name : null, d.residualShareHolder ? l.person.get(id(d.residualShareHolder)!)?.name : null, d.ownerShareParts],
  },
  UnitFeeSettings: {
    sql: [UNIT_SQL("t.unit_id"), jsonb("t.additional_fees"), "t.is_deleted",
      `(SELECT ${ms("m.start_date")} || '|' || m.origin || '|' || m.is_active FROM pm_management_mandates m WHERE m.id = t.mandate_id)`],
    mongo: (d, l) => {
      const m = d.mandateId ? l.mandate.get(id(d.mandateId)!) : undefined;
      return [unitName(l, d.unitId), jsonbText(d.additionalFees), d.isDeleted, m ? `${t(m.startDate)}|${String(m.origin)}|${String(m.isActive)}` : null];
    },
  },
  ManagementMandate: {
    sql: [UNIT_SQL("t.unit_id"), OWNERSHIP_SQL("t.ownership_id"), EMAIL_SQL("t.representative_owner_user_id"), PERSON_SQL("t.representative_person_id"),
      ms("t.start_date"), ms("t.end_date"), "t.is_active", "t.origin", jsonb("t.closed_fee_terms"), "t.fees_are_assumed", "t.period_apportionment", "t.is_deleted"],
    mongo: (d, l) => [unitName(l, d.unitId), ownershipName(l, d.ownershipId), d.representativeOwnerUserId ? l.user.get(id(d.representativeOwnerUserId)!)?.email : null,
      d.representativePersonId ? l.person.get(id(d.representativePersonId)!)?.name : null, t(d.startDate), t(d.endDate), d.isActive, d.origin,
      d.closedFeeTerms === undefined || d.closedFeeTerms === null ? null : jsonbText(d.closedFeeTerms), d.feesAreAssumed, d.periodApportionment, d.isDeleted],
  },
  UnitEvent: {
    // sourceRef is the id of the row the event records (an Ownership, a Lease, a role row): it differs by design and is
    // left out; personIds are rendered as the Persons' names, sorted. A fixture row's person_ids hold the MongoDB ids as the
    // load copied them (the array is not translated), so a Person is matched by its id OR its legacy_id.
    sql: [UNIT_SQL("t.unit_id"), "t.type", "t.origin", ms("t.occurred_on"), "t.module", "t.source_kind", "t.source_deleted",
      `(SELECT coalesce(string_agg(p.name, ',' ORDER BY convert_to(p.name,'UTF8')), '') FROM core_persons p WHERE p.id = ANY(t.person_ids) OR p.legacy_id = ANY(t.person_ids))`,
      PERSON_SQL("t.authorised_by_person_id")],
    mongo: (d, l) => [unitName(l, d.unitId), d.type, d.origin, t(d.occurredOn), d.module, d.sourceKind, d.sourceDeleted,
      ((d.personIds as unknown[] | undefined) ?? []).map((p) => String(l.person.get(id(p)!)?.name ?? "")).sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))).join(","),
      d.authorisedByPersonId ? l.person.get(id(d.authorisedByPersonId)!)?.name : null],
  },
  Unit: {
    sql: [UNIT_SQL("t.id"), "t.status", "t.is_deleted"],
    mongo: (d, l) => [unitName(l, d._id), d.status, d.isDeleted],
  },
  RentalProfile: {
    sql: [UNIT_SQL("t.unit_id"), "t.status"],
    mongo: (d, l) => [unitName(l, d.unitId), d.status],
  },
};

function pg(sql: string): string {
  return execFileSync("docker", ["exec", "sukaan-pg", "psql", "-U", "sukaan", "-d", PG_DB, "-v", "ON_ERROR_STOP=1", "-tAc", sql], { encoding: "utf8" }).replace(/\r/g, "").trim();
}

async function main() {
  if (!MONGO || !PG_DB) cannot("--mongo and --pg-db are required");
  const { MongoClient } = createRequire(path.join(API, "package.json"))("mongodb") as typeof import("mongodb");
  const client = await MongoClient.connect(MONGO);
  const db = client.db(DB);
  const all = async (c: string) => (await db.collection(c).find({}).toArray()) as unknown as Doc[];
  const docs: Record<string, Doc[]> = {};
  for (const T of TABLES) docs[T] = await all(MAP[T].collection);
  const byId = (rows: Doc[]) => new Map(rows.map((r) => [String(r._id), r]));
  const l: Lookups = {
    unit: byId(docs.Unit),
    building: byId(await all("Building")),
    user: byId(await all("User")),
    person: byId(await all("core_persons")),
    ownership: byId(docs.Ownership),
    mandate: byId(docs.ManagementMandate),
  };
  await client.close();
  const tables: Record<string, { postgres: string; mongo: string; equal: boolean }> = {};
  for (const T of TABLES) {
    const k = KEYS[T];
    const sql = moneyChecksumSql(T, { key: k.sql }, MAP);
    const postgres = pg(sql);
    const lines = docs[T].map((d) => moneyChecksumLine(T, d, k.mongo(d, l).map((v) => (v === undefined ? null : v)), MAP));
    const mongo = checksumOfLines(lines);
    tables[T] = { postgres, mongo, equal: Boolean(postgres) && postgres === mongo };
    if (LINES) {
      fs.mkdirSync(LINES, { recursive: true });
      fs.writeFileSync(path.join(LINES, `${T}.postgres.txt`), pg(sql.replace(/^SELECT .*? FROM \(/, "SELECT l FROM (") + " ORDER BY convert_to(l,'UTF8')") + "\n");
      fs.writeFileSync(path.join(LINES, `${T}.mongo.txt`), [...lines].sort((a, b) => Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"))).join("\n") + "\n");
    }
  }
  const over = (side: "postgres" | "mongo") => crypto.createHash("sha256").update(TABLES.map((T) => `${T} ${tables[T][side]}\n`).join(""), "utf8").digest("hex");
  const equal = TABLES.every((T) => tables[T].equal);
  const out = JSON.stringify({ tables, postgres: over("postgres"), mongo: over("mongo"), equal }) + "\n";
  if (OUT) fs.writeFileSync(OUT, out);
  process.stdout.write(out);
  process.exit(equal ? 0 : 1);
}
if (require.main === module) main().catch((e) => cannot((e as Error).stack ?? String(e)));
