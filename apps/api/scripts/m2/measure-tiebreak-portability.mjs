#!/usr/bin/env node
/*
 * TICKET 72, THE SECOND HALF OF THE MEASUREMENT: WHICH CANDIDATE SECOND KEY ORDERS THE TWO ENGINES
 * THE SAME WAY?
 *
 * measure-invoice-tie-order.mjs measured the reference arm alone and answered: MongoDB's within-tie
 * order is a function of the collection's physical layout (the layout control flips it by inserting
 * the same documents in another order) and NO deterministic key reproduces it. So the second key
 * cannot be chosen to PRESERVE Mongo's order - it has to be chosen so that BOTH ARMS OBEY IT
 * IDENTICALLY, and that is this probe's question.
 *
 * A key orders both arms identically only if its VALUE survives the port AND its comparison is the
 * same comparison on both engines. Two ways that fails, both measured here rather than argued:
 *
 *   - `id`: the PostgreSQL row's id is NOT the MongoDB ObjectId. It is `derivedId(model, legacyHex)`
 *     = "c" + base36(sha256("m2|Invoice|" + hex)) (migrate-financial-manager.mjs:137), and the
 *     production import writes a `cuid()` (schema.postgres.prisma:2166). Either way the id order is
 *     a permutation unrelated to the ObjectId order, so `{ id: "desc" }` - the key ticket 72 called
 *     "likely" - would order the two arms by two different things.
 *   - a STRING key (`invoiceNumber`): same characters on both arms, but MongoDB compares by code
 *     unit and PostgreSQL by its database collation (tickets 63/64's whole subject). Agreement has
 *     to be measured on the real column in the real container.
 *
 * For every company's live invoice set (isDeleted false, status <> CANCELLED - listInvoices' default
 * tab) it reads the sequence from each engine under each candidate ORDER BY, maps both to the
 * MongoDB ObjectId (PostgreSQL through legacy_id), and compares. It also reads the CURRENT handler's
 * order (invoiceDate desc, no second key) from both arms, twice each, and the paged slices, so the
 * defect and the fix are measured by one probe on one build.
 *
 * READ-ONLY on both arms: find/aggregate on MongoDB, SELECT on PostgreSQL.
 *
 * EXIT CODE IS THE VERDICT: 0 = at least one candidate orders BOTH arms identically for every
 * company AND is a total order (no residual tie) on both; 1 = measured, and no candidate does;
 * 2 = could not answer.
 * Environment: AB_MONGO_URL (or --mongo=), AB_POSTGRES_URL (or --postgres=), AB_MONGO_DB optional.
 */
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "..", "..");
const require = createRequire(path.join(API, "package.json"));
const { MongoClient } = require("mongodb");
const { PrismaClient } = require(path.join(API, "node_modules", ".prisma", "client-postgres"));

const arg = (n) => (process.argv.find((a) => a.startsWith(`--${n}=`)) ?? "").split("=").slice(1).join("=") || null;
const MONGO_URL = arg("mongo") ?? process.env.AB_MONGO_URL;
const PG_URL = arg("postgres") ?? process.env.AB_POSTGRES_URL;
if (!MONGO_URL || !PG_URL) { console.error("need AB_MONGO_URL and AB_POSTGRES_URL (or --mongo= / --postgres=)"); process.exit(2); }
const redact = (u) => String(u).replace(/:\/\/[^/@:]+:[^/@]*@/, "://***:***@");
const hex = (v) => (v && typeof v === "object" && typeof v.toHexString === "function" ? v.toHexString() : String(v));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// candidate second keys: the MongoDB field, the PostgreSQL column, the direction
const CANDIDATES = [
  { name: "id_desc", mongo: "_id", pg: "id", dir: -1, portableValue: false, why: "the PostgreSQL id is derived/cuid, not the ObjectId" },
  { name: "id_asc", mongo: "_id", pg: "id", dir: 1, portableValue: false, why: "the PostgreSQL id is derived/cuid, not the ObjectId" },
  { name: "createdAt_desc", mongo: "createdAt", pg: "created_at", dir: -1, portableValue: true, why: "a timestamp copied verbatim by the import; no collation" },
  { name: "createdAt_asc", mongo: "createdAt", pg: "created_at", dir: 1, portableValue: true, why: "a timestamp copied verbatim by the import; no collation" },
  { name: "invoiceNumber_desc", mongo: "invoiceNumber", pg: "invoice_number", dir: -1, portableValue: true, why: "unique per company by constraint; a STRING, so its comparison is a collation question" },
  { name: "invoiceNumber_asc", mongo: "invoiceNumber", pg: "invoice_number", dir: 1, portableValue: true, why: "unique per company by constraint; a STRING, so its comparison is a collation question" },
];

const mongo = new MongoClient(MONGO_URL, { directConnection: false });
const pg = new PrismaClient({ datasources: { db: { url: PG_URL } } });
let exitCode = 2;
try {
  await mongo.connect();
  const dbName = process.env.AB_MONGO_DB ?? new URL(MONGO_URL.replace("mongodb://", "http://")).pathname.replace(/^\//, "");
  if (!dbName) throw new Error("no MongoDB database name: set AB_MONGO_DB");
  const inv = mongo.db(dbName).collection("Invoice");

  const collation = await pg.$queryRawUnsafe(
    `select datcollate, datctype, (select collname from pg_collation c join pg_attribute a on a.attcollation = c.oid join pg_class t on t.oid = a.attrelid where t.relname = 'invoice' and a.attname = 'invoice_number') as column_collation from pg_database where datname = current_database()`,
  );
  // The table is named, not guessed: `invoice_number` also exists on owner_invoice, and a probe that
  // takes the first match would measure another table's order and report it as this route's.
  const TABLE = "invoice";
  const COMPANY = "company";
  const cols = await pg.$queryRawUnsafe(
    `select table_name, column_name from information_schema.columns where table_schema = 'public' and table_name in ($1, $2)`,
    TABLE,
    COMPANY,
  );
  for (const need of [[TABLE, "invoice_number"], [TABLE, "invoice_date"], [TABLE, "created_at"], [TABLE, "legacy_id"], [TABLE, "company_id"], [TABLE, "is_deleted"], [TABLE, "status"], [COMPANY, "legacy_id"]])
    if (!cols.some((c) => c.table_name === need[0] && c.column_name === need[1])) throw new Error(`PostgreSQL has no ${need[0]}.${need[1]}`);

  const companies = await inv
    .aggregate([{ $match: { isDeleted: false, status: { $ne: "CANCELLED" } } }, { $group: { _id: "$companyId", n: { $sum: 1 } } }, { $sort: { n: -1, _id: 1 } }])
    .toArray();

  const out = [];
  for (const c of companies) {
    const companyId = hex(c._id);
    const match = { companyId: c._id, isDeleted: false, status: { $ne: "CANCELLED" } };
    const rows = await inv.find(match).toArray();
    if (rows.length < 2) continue;
    // the PostgreSQL company id, through legacy_id - the same row set, named the way each arm names it
    const pgCompany = await pg.$queryRawUnsafe(`select id from company where legacy_id = $1`, companyId);
    const pgCompanyId = pgCompany[0]?.id;
    if (!pgCompanyId) throw new Error(`no PostgreSQL company row with legacy_id ${companyId}`);
    const PGWHERE = `where company_id = $1 and is_deleted = false and status <> 'CANCELLED'`;

    const mongoSeq = async (second) =>
      (await inv.aggregate([{ $match: match }, { $sort: second ? { invoiceDate: -1, [second.mongo]: second.dir } : { invoiceDate: -1 } }]).toArray()).map((r) => hex(r._id));
    const pgSeq = async (second) =>
      (
        await pg.$queryRawUnsafe(
          `select legacy_id from ${TABLE} ${PGWHERE} order by invoice_date desc${second ? `, ${second.pg} ${second.dir === 1 ? "asc" : "desc"}` : ""}`,
          pgCompanyId,
        )
      ).map((r) => r.legacy_id);

    // the handler as it stands: no second key, read twice on each arm
    const noKey = {
      mongo1: await mongoSeq(null),
      mongo2: await mongoSeq(null),
      pg1: await pgSeq(null),
      pg2: await pgSeq(null),
    };

    const candidates = {};
    for (const cand of CANDIDATES) {
      const m = await mongoSeq(cand);
      const p = await pgSeq(cand);
      // residual ties: two rows sharing invoiceDate AND the candidate's value
      const groups = new Map();
      for (const r of rows) {
        const k = `${r.invoiceDate instanceof Date ? r.invoiceDate.toISOString() : r.invoiceDate}|${cand.mongo === "_id" ? hex(r._id) : r[cand.mongo] instanceof Date ? r[cand.mongo].toISOString() : String(r[cand.mongo])}`;
        groups.set(k, (groups.get(k) ?? 0) + 1);
      }
      candidates[cand.name] = {
        portableValue: cand.portableValue,
        why: cand.why,
        bothArmsIdentical: same(m, p),
        firstDivergesAt: same(m, p) ? null : m.findIndex((x, i) => x !== p[i]),
        isATotalOrder: [...groups.values()].every((n) => n === 1),
        mongoStable: same(m, await mongoSeq(cand)),
        pgStable: same(p, await pgSeq(cand)),
      };
    }

    out.push({
      companyId,
      rows: rows.length,
      currentHandlerNoSecondKey: {
        mongoStableAcrossTwoReads: same(noKey.mongo1, noKey.mongo2),
        pgStableAcrossTwoReads: same(noKey.pg1, noKey.pg2),
        armsIdentical: same(noKey.mongo1, noKey.pg1),
        rowsInCommonInTheSameSlot: noKey.mongo1.filter((x, i) => x === noKey.pg1[i]).length,
        page1of50InCommon: noKey.mongo1.slice(0, 50).filter((x) => noKey.pg1.slice(0, 50).includes(x)).length,
      },
      candidates,
    });
  }

  const names = CANDIDATES.map((c) => c.name);
  const summary = Object.fromEntries(
    names.map((n) => [n, {
      ordersBothArmsIdenticallyEverywhere: out.length > 0 && out.every((o) => o.candidates[n].bothArmsIdentical),
      isATotalOrderEverywhere: out.length > 0 && out.every((o) => o.candidates[n].isATotalOrder),
      portableValue: CANDIDATES.find((c) => c.name === n).portableValue,
    }]),
  );
  const winners = names.filter((n) => summary[n].ordersBothArmsIdenticallyEverywhere && summary[n].isATotalOrderEverywhere);
  const verdict = winners.length > 0 ? "PASS" : "FAIL";
  process.stdout.write(
    JSON.stringify(
      { ticket: 72, probe: "which second ORDER BY key orders both arms identically", mongoUrl: redact(MONGO_URL), mongoDb: dbName, postgresUrl: redact(PG_URL), postgresTable: TABLE, postgresCollation: collation, companiesMeasured: out.length, summary, keysThatOrderBothArmsIdenticallyAndTotally: winners, verdict, companies: out },
      null,
      2,
    ) + "\n",
  );
  exitCode = verdict === "PASS" ? 0 : 1;
} catch (e) {
  console.error(String(e?.stack ?? e));
  exitCode = 2;
}
await pg.$disconnect().catch(() => {});
await mongo.close().catch(() => {});
process.exit(exitCode);
