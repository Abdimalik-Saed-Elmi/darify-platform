#!/usr/bin/env node
/*
 * M2 (worker `m2-core-manager`) - THE DATA MIGRATION for the 27 read routes of eight groups.
 *
 * It does what M1b's migrate-company-building-unit.mjs does, for 27 tables instead of 3, and it
 * keeps M1b's discipline item for item:
 *
 *   - IDEMPOTENT and RE-RUNNABLE: every row is written by `upsert` keyed on `legacy_id`, and the
 *     surrogate `id` is DERIVED from the legacy ObjectId (sha256 -> base36), so a second run against
 *     the same source converges to the same rows with the same ids.
 *   - `created_at` / `updated_at` are CARRIED from the source, never now(): a clock in a migration
 *     moves the checksum on every run and the idempotency claim becomes untestable.
 *   - `legacyId` on EVERY row, carrying the ObjectId the row had in MongoDB. The two tables that
 *     cannot carry one are named in model-set-core-manager.json's `derivedTables` with the reason.
 *   - COUNTS and CHECKSUMS come from the database, not from this script's memory: it writes
 *     `measure.sql` for its own table list and the runner applies it with psql, so the sha256 is
 *     computed INSIDE PostgreSQL over every row's `to_jsonb(row)::text`.
 *   - MONEY: no Float is transformed without `docs/scripts/money-verdicts/verdicts.json`'s verdict
 *     for that exact field, and a Float with no verdict is a STOP, not a guess. Every scale is 1 -
 *     see MONEY below.
 *
 * WHERE IT DIFFERS FROM M1b, declared rather than left to be noticed. M1b renders one SQL file and
 * the caller applies it, which is what lets its verdict be psql's exit code. This writes through the
 * generated PostgreSQL client instead, because 27 tables x ~30 columns of hand-rendered SQL literals
 * is a transcription job with a transcription job's error rate, and because the client already knows
 * every column's name, type, enum and array-ness from its own DMMF. The verdict is NOT weakened by
 * that: this script's own exit code is one channel, and the counts and checksums the verdict is read
 * from are still produced by psql against the database, in `run-core-manager.sh`.
 *
 * MONEY, in full. All 42 Float fields across these 27 tables have a verdict in verdicts.json (116
 * MONEY, 14 RATE, 30 QUANTITY, 4 GEO, 1 BASIS_POINTS across the schema's 169). EVERY SCALE HERE IS 1,
 * deliberately, and for M1b's reason: ticket 34 ("Expand: minor-unit columns beside the floats") has
 * not run, schema.postgres.prisma still types these columns `Float`, and the integer minor-unit
 * columns the verdicts convert INTO do not exist. Scaling by 100 into a column still declared Float
 * would be an undeclared scale change, and it would redden every money comparison in the comparator
 * by construction. A field reaching `money()` with no verdict throws.
 *
 *   node scripts/m2/migrate-core-manager.mjs --report=<path> [--set=<model-set.json>] [--gate=<name>]
 *
 * `--set` and `--gate` were added by M2 worker `m2-accounting` (25 Nov 2026) and default to
 * model-set-core-manager.json and `m2-core-manager-migration`, so that lane's run is byte-for-byte
 * the run it was. NOTHING ELSE in this file changed. The whole migration is already driven by that
 * JSON's `models`, `opaqueIdColumns`, `fieldRenames`, `derivedColumns` and `derivedTables`, so a
 * second lane needs a second DECLARATION, not a second migrator. The file keeps its name because
 * `run-core-manager.sh` and that lane's finding both cite this path: the name is a wart rather than
 * a description, declared here instead of fixed by a rename that would move another worker's
 * artifact under it.
 *
 * Environment: M2_SOURCE_MONGO_URL, M2_SOURCE_MONGO_DB (the live old system, read-only),
 * M2_MONGO_URL (this worker's own mongod - the MongoDB side of the comparison),
 * M2_MONGO_DB, DATABASE_URL_POSTGRES (this worker's own PostgreSQL database).
 */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API_ROOT = path.resolve(HERE, "..", "..");
const REPO_ROOT = path.resolve(API_ROOT, "..", "..");
const require = createRequire(path.join(API_ROOT, "package.json"));

const { MongoClient } = require("mongodb");
const { PrismaClient: PostgresPrismaClient, Prisma: PostgresPrisma } = require(
  path.join(API_ROOT, "node_modules", ".prisma", "client-postgres"),
);
// Through @prisma/client, as the app does: pnpm may generate the MongoDB client inside its store
// (node_modules/.pnpm/@prisma+client*/node_modules/.prisma/client), not under apps/api (ticket 53 re-run).
// TICKET 66: main's ticket-53 line - the FIRST of the TWO marked ticket-66 changes to this lane-owned copy of
// the branch's loader (the second is the opt-in embedded-id rewrite, P66_EMBEDDED_IDS, below).
const { Prisma: MongoPrisma } = require("@prisma/client");

const argv = process.argv.slice(2);
const flag = (n) => (argv.find((a) => a.startsWith(`--${n}=`)) || "").split("=").slice(1).join("=");
const REPORT_PATH = flag("report") || null;
const SET_PATH = flag("set") ? path.resolve(flag("set")) : path.join(HERE, "model-set-core-manager.json");
const GATE = flag("gate") || "m2-core-manager-migration";

const SET = JSON.parse(fs.readFileSync(SET_PATH, "utf8"));
const VERDICTS_PATH = path.join(REPO_ROOT, "docs", "scripts", "money-verdicts", "verdicts.json");
const VERDICTS = JSON.parse(fs.readFileSync(VERDICTS_PATH, "utf8")).verdicts;

const SOURCE_MONGO_URL = process.env.M2_SOURCE_MONGO_URL || "mongodb://127.0.0.1:27017";
const SOURCE_MONGO_DB = process.env.M2_SOURCE_MONGO_DB || "sukaan_b23_test";
const MONGO_URL = process.env.M2_MONGO_URL || "mongodb://127.0.0.1:27202/?replicaSet=m2cm";
const MONGO_DB = process.env.M2_MONGO_DB || "m2_core_manager_mongo";
const POSTGRES_URL = process.env.DATABASE_URL_POSTGRES;
if (!POSTGRES_URL) {
  process.stderr.write("M2-MIGRATE STOP: DATABASE_URL_POSTGRES is not set\n");
  process.exit(2);
}

const pgModels = new Map(PostgresPrisma.dmmf.datamodel.models.map((m) => [m.name, m]));
const mongoModels = new Map(MongoPrisma.dmmf.datamodel.models.map((m) => [m.name, m]));
const MODELS = SET.models;
const MODEL_SET = new Set(MODELS);
const DERIVED = SET.derivedTables;
const OPAQUE = SET.opaqueIdColumns;
const RENAMES = SET.fieldRenames;
const DERIVED_COLUMNS = SET.derivedColumns;
/*
 * A POLYMORPHIC ID COLUMN, whose target TABLE is decided by a sibling column (m2-accounting,
 * 25 Nov 2026). Default `{}`, so `m2-core-manager` is unmoved.
 *
 * THE FINDING THAT MADE THIS NECESSARY, and it is the silent-empty-answer fault once more.
 * `JournalEntry.sourceId` is the record a journal entry was posted FROM, and WHICH TABLE that is
 * depends on `sourceType` - an Invoice for INVOICE, a FinancialPayment for PAYMENT, and seventeen
 * more. There is no relation, so nothing in the schema says it is an id at all, and the first
 * declaration of this lane therefore wrote it `false`: carry it across untouched. The result was
 * NOT an error. It was 1,016 journal lines whose `tenant` came back `null` on the PostgreSQL side
 * and a parties list that went from 32 tenants to one fallback row, because `describeSources` looks
 * the source record up BY THAT ID and a MongoDB ObjectId matches no PostgreSQL row. Declaring that
 * as a difference in the port would have been declaring a defect in this migration.
 *
 * So the column is declared with its discriminator and a map from each discriminator value to the
 * model that value's id lives in, and a value whose model is OUTSIDE the declared set is carried
 * verbatim AND COUNTED under `unresolvedDiscriminated`, by discriminator value - never nulled,
 * because the row is real and nulling it would lose it, and never silent.
 */
const DISCRIMINATED = SET.discriminatedIdColumns ?? {};

/** The MongoDB field this PostgreSQL field reads from: the declared rename, or the same name. */
/*
 * AN ID INSIDE A JSON COLUMN (m2-hrm-branches, 26 Nov 2026). `PayrollLine.allowanceBreakdown` is a
 * Json array of `{ id, name, amount }` and that `id` is an Allowance's id - a foreign key no schema
 * can see, because it lives inside a Json value. Carried verbatim it leaves a MongoDB ObjectId in a
 * PostgreSQL row, which is the polymorphic-id fault in its quietest form. So it is DECLARED, per
 * column and per target model, and an element whose id resolves to nothing is a STOP, not a guess.
 * Absent from a model set, this does nothing: no other lane declares it.
 */
const JSON_EMBEDDED_IDS = SET.jsonEmbeddedIds ?? {};
const sourceFieldOf = (model, field) => RENAMES[`${model}.${field}`] || field;

const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const B36 = "0123456789abcdefghijklmnopqrstuvwxyz";

/**
 * The surrogate id, DERIVED from the legacy ObjectId, so a re-run writes the same id for the same
 * source row and the second run's checksum can be compared with the first's. `m2|` rather than
 * M1b's `m1b|`: the two migrations are different table sets into different databases, and a shared
 * prefix would invite the belief that their ids are interchangeable.
 */
function derivedId(model, legacyHex) {
  let n = BigInt("0x" + createHash("sha256").update("m2|" + model + "|" + legacyHex).digest("hex"));
  let out = "";
  while (out.length < 24) {
    out = B36[Number(n % 36n)] + out;
    n /= 36n;
  }
  return "c" + out.slice(-24);
}

const hex = (v) => (v == null ? null : typeof v === "object" && typeof v.toHexString === "function" ? v.toHexString() : String(v));

/*
 * TICKET 66 - A DECLARED ADDITION TO THIS LANE-OWNED COPY: ids EMBEDDED IN A STRING COLUMN.
 *
 * m2-associations found it first and main's fixture-lane.ts carries it as `rewriteEmbedded`:
 * LedgerAccount.uniqueKey is `${companyId}:${systemKey}` (services/books/chart-of-accounts.ts:115)
 * and JournalEntry.postingKey embeds the Company and the source record. Carried verbatim, they hold
 * MongoDB ids on the PostgreSQL side, so ensureChartOfAccounts finds no existing key and a GET re-seeds
 * the whole chart (M2-accounting-port66-1202/first-contact). The application reads these keys BY the
 * translated ids, so a loader that does not translate them produces a migration artifact, not a
 * product difference.
 *
 * P66_EMBEDDED_IDS names a JSON file {"columns": {"Model.field": "why"}}, each column MEASURED by
 * measure-embedded-ids-port66.mjs. Every 24-hex token naming a row of the source set is replaced by
 * that row's derived PostgreSQL id (derivedId is a pure function of model and ObjectId, so a forward
 * reference translates too); a token naming no row is left and counted. UNSET, THIS LOADER BEHAVES
 * EXACTLY AS ITS BRANCH'S.
 */
const EMBEDDED = process.env.P66_EMBEDDED_IDS ? JSON.parse(fs.readFileSync(process.env.P66_EMBEDDED_IDS, "utf8")).columns : {};
const embeddedOwner = new Map(); // ObjectId hex -> the first model, in load order, whose document has it as _id
const embeddedCounts = new Map(); // column -> { rewritten, leftUnresolved }
function rewriteEmbeddedIds(column, value) {
  const c = embeddedCounts.get(column) || { rewritten: 0, leftUnresolved: 0 };
  embeddedCounts.set(column, c);
  const swap = (str) =>
    str.replace(/[0-9a-f]{24}/gi, (tok) => {
      const owner = embeddedOwner.get(tok.toLowerCase());
      if (!owner) {
        c.leftUnresolved += 1;
        return tok;
      }
      c.rewritten += 1;
      return derivedId(owner, tok.toLowerCase());
    });
  if (typeof value === "string") return swap(value);
  if (value && typeof value === "object") return JSON.parse(swap(JSON.stringify(value)));
  return value;
}

/** A number reaching this without a MONEY-VERDICTS verdict for its exact field is a STOP. */
function money(model, field, value) {
  const key = `${model}.${field}`;
  const v = VERDICTS[key];
  if (!v) throw new Error(`STOP: ${key} holds a Float and has no verdict in ${VERDICTS_PATH}. Not transformed, not guessed.`);
  if (value === undefined || value === null) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`STOP: ${key} is not a finite number: ${value}`);
  // scale 1, deliberately. See MONEY in this file's header.
  return n;
}

function mongoCollectionOf(model) {
  const m = mongoModels.get(model);
  if (!m) throw new Error(`the generated MongoDB client has no model ${model}`);
  return m.dbName || model;
}

function pgTableOf(model) {
  const dbName = pgModels.get(model)?.dbName;
  if (!dbName) throw new Error(`the generated PostgreSQL client gives no @@map table name for ${model}`);
  return dbName;
}

/** scalar foreign key column -> target model, from the DECLARED relations only. */
function relationForeignKeys(model) {
  const out = new Map();
  for (const f of pgModels.get(model).fields) {
    if (f.kind === "object" && (f.relationFromFields || []).length === 1) out.set(f.relationFromFields[0], f.type);
  }
  return out;
}

async function main() {
  const takenAt = new Date().toISOString();
  const report = {
    gate: GATE,
    modelSet: SET_PATH,
    takenAt,
    source: { url: redact(SOURCE_MONGO_URL), database: SOURCE_MONGO_DB },
    mongoSide: { url: redact(MONGO_URL), database: MONGO_DB, counts: {} },
    postgresSide: { url: redact(POSTGRES_URL), database: databaseOf(POSTGRES_URL), counts: {} },
    sourceCounts: {},
    moneyFields: {},
    nulledForeignKeys: [],
    derivedTables: {},
    refusals: [],
  };

  // ---- 0. the closure is ASSERTED, not believed ----------------------------------------------
  for (const model of MODELS) {
    if (model in DERIVED) continue;
    const p = pgModels.get(model);
    if (!p) throw new Error(`the generated PostgreSQL client has no model ${model}`);
    if (!p.fields.some((f) => f.name === "legacyId")) throw new Error(`${model} has no legacyId column, and is not declared in derivedTables`);
    for (const f of p.fields) {
      if (f.kind !== "object" || (f.relationFromFields || []).length !== 1) continue;
      if (MODEL_SET.has(f.type)) continue;
      const scalar = p.fields.find((x) => x.name === f.relationFromFields[0]);
      if (scalar?.isRequired)
        throw new Error(
          `STOP: ${model}.${f.relationFromFields[0]} is REQUIRED and points at ${f.type}, which is outside the declared set. ` +
            `${model} cannot land without ${f.type}; add it to model-set-core-manager.json or take ${model} out.`,
        );
    }
    // Every `*Id`/`*Ids` String scalar must be backed by a relation or declared, or this refuses.
    const fks = relationForeignKeys(model);
    const undeclared = p.fields
      .filter((f) => f.kind === "scalar" && f.type === "String" && /Ids?$/.test(f.name) && f.name !== "legacyId" && !fks.has(f.name) && !(`${model}.${f.name}` in OPAQUE) && !(`${model}.${f.name}` in DISCRIMINATED))
      .map((f) => `${model}.${f.name}`);
    if (undeclared.length)
      throw new Error(`STOP: these id columns are backed by no relation and are not declared in opaqueIdColumns: ${undeclared.join(", ")}`);
    for (const f of p.fields) {
      if (f.type === "Float" && !VERDICTS[`${model}.${f.name}`])
        throw new Error(`STOP: ${model}.${f.name} is a Float with no verdict in ${VERDICTS_PATH}`);
      if (f.type === "Float") report.moneyFields[`${model}.${f.name}`] = { verdict: VERDICTS[`${model}.${f.name}`].verdict, scale: 1 };
    }
  }

  // ---- 1. the MongoDB side: an exact document copy of the source, `_id`s preserved ------------
  // This is the LEFT side of the comparison: the live old system's own documents, read by the
  // application's own handlers through the MongoDB client. It is a copy rather than the source
  // itself because the plant mutates a database and the source is another lane's to read.
  const src = new MongoClient(SOURCE_MONGO_URL);
  await src.connect();
  const mine = new MongoClient(MONGO_URL);
  await mine.connect();
  const sdb = src.db(SOURCE_MONGO_DB);
  const tdb = mine.db(MONGO_DB);
  const sourceDocs = new Map();
  for (const model of MODELS) {
    if (model in DERIVED) continue;
    const coll = mongoCollectionOf(model);
    const docs = await sdb.collection(coll).find({}).sort({ _id: 1 }).toArray();
    sourceDocs.set(model, docs);
    for (const d of docs) { const h = hex(d._id); if (h && !embeddedOwner.has(h)) embeddedOwner.set(h, model); } // ticket 66
    report.sourceCounts[model] = docs.length;
    await tdb.collection(coll).deleteMany({});
    /*
     * THE COPY KEEPS ITS BSON TYPES (m2-hrm-branches, 26 Nov 2026 - measured, and it was wrong in
     * every lane that took this migrator). Reading with the driver's defaults turns a BSON double
     * into a JS number and a BSON long into a JS number, and writing a whole-valued JS number back
     * stores a BSON int32. So `Allowance.amount: 50.0` (double) landed in the lane's MongoDB as
     * `50` (int), and `Payroll.year: Long(2026)` as int - on every money Float holding a whole
     * amount. MongoDB's own `dbHash` said so: 38 of this lane's 59 collections hashed differently
     * from the source they were "copied" from, with equal document counts. Nothing a Prisma read
     * returns changes, which is why no comparator saw it; but "the MongoDB side is the source" was
     * not true, and it is the side every money comparison is measured against.
     *
     * So the documents that are WRITTEN are read a second time with `promoteValues: false`, which
     * hands back Double / Int32 / Long wrappers that serialise to exactly the type they came from.
     * `docs` (promoted) is still what the PostgreSQL transform reads. run-hrm-branches.sh asserts
     * the result with dbHash: every copied collection must hash equal to its source.
     */
    const typed = await sdb
      .collection(coll)
      .find({}, { promoteValues: false, promoteLongs: false, promoteBuffers: false })
      .sort({ _id: 1 })
      .toArray();
    if (typed.length !== docs.length) throw new Error(`the source moved under the copy: ${model} read ${docs.length} then ${typed.length}`);
    if (typed.length) await tdb.collection(coll).insertMany(typed);
    const back = await tdb.collection(coll).countDocuments();
    report.mongoSide.counts[model] = back;
    if (back !== docs.length) throw new Error(`the MongoDB side did not land: ${model} copied ${docs.length} and reads back ${back}`);
  }
  await src.close();
  await mine.close();

  // ---- 2. the PostgreSQL side: upsert on legacy_id, ids derived from the ObjectId -------------
  const pg = new PostgresPrismaClient({ datasources: { db: { url: POSTGRES_URL } } });
  const idMap = new Map(); // model -> (legacyHex -> derived id)
  const nulled = new Map();
  const unresolvedDisc = new Map();
  const jsonResolved = new Map();
  try {
    for (const model of MODELS) {
      if (model in DERIVED) continue;
      const p = pgModels.get(model);
      const fks = relationForeignKeys(model);
      for (const [key, target] of Object.entries(OPAQUE)) {
        const [m, field] = key.split(".");
        if (m === model && typeof target === "string") fks.set(field, target);
      }
      const scalars = p.fields.filter((f) => (f.kind === "scalar" || f.kind === "enum") && f.name !== "id" && f.name !== "legacyId");
      /*
       * A column that is NOT NULL on the PostgreSQL side, has no default, and has neither a source
       * field (under its own name or a declared rename) nor a `derivedColumns` entry, is a STOP.
       * This check exists because the first run did not have it: UtilityCompany.companyId is
       * `parentCompanyId` in MongoDB, the column was simply left unset, and the only thing said
       * about it was Prisma's `Argument parentCompany is missing`.
       */
      const sampleDoc = sourceDocs.get(model)[0];
      if (sampleDoc) {
        for (const f of scalars) {
          if (!f.isRequired || f.hasDefaultValue) continue;
          if (`${model}.${f.name}` in DERIVED_COLUMNS) continue;
          if (sourceFieldOf(model, f.name) in sampleDoc) continue;
          throw new Error(
            `STOP: ${model}.${f.name} is NOT NULL with no default on the PostgreSQL side, and the MongoDB ` +
              `document has no "${sourceFieldOf(model, f.name)}". Declare it in fieldRenames or derivedColumns.`,
          );
        }
      }
      const map = new Map();
      const delegate = pg[lower(model)];
      for (const doc of sourceDocs.get(model)) {
        const legacy = hex(doc._id);
        const id = derivedId(model, legacy);
        const data = {};
        for (const [key, spec] of Object.entries(DERIVED_COLUMNS)) {
          if (key.startsWith("$")) continue;
          const [m, field] = key.split(".");
          if (m !== model) continue;
          const parentLegacy = hex(doc[spec.fromRelation]);
          const parent = sourceDocs.get(spec.ofModel)?.find((d) => hex(d._id) === parentLegacy);
          if (!parent) throw new Error(`STOP: ${key} is derived from the ${spec.ofModel} of ${spec.fromRelation}=${parentLegacy}, which the source set does not hold`);
          const takenLegacy = hex(parent[sourceFieldOf(spec.ofModel, spec.takeField)]);
          const relTarget = relationForeignKeys(spec.ofModel).get(spec.takeField) || OPAQUE[`${spec.ofModel}.${spec.takeField}`];
          const resolved = typeof relTarget === "string" ? idMap.get(relTarget)?.get(takenLegacy) : takenLegacy;
          if (!resolved) throw new Error(`STOP: ${key} could not be derived: ${spec.ofModel}.${spec.takeField}=${takenLegacy} resolves to nothing`);
          data[field] = resolved;
        }
        for (const f of scalars) {
          const mongoName = sourceFieldOf(model, f.name);
          if (!(mongoName in doc)) continue;
          let value = doc[mongoName];
          if (value === undefined) continue;
          const opaqueKey = `${model}.${f.name}`;
          // A POLYMORPHIC ID COLUMN: the target table is the sibling discriminator's. See
          // DISCRIMINATED at the top of this file.
          if (opaqueKey in DISCRIMINATED) {
            const spec = DISCRIMINATED[opaqueKey];
            const kind = String(doc[spec.by] ?? "(absent)");
            const target = spec.map[kind];
            const legacyTarget = hex(value);
            if (!legacyTarget) {
              data[f.name] = null;
            } else if (!(kind in spec.map)) {
              throw new Error(
                `STOP: ${opaqueKey} is discriminated by ${spec.by} and the value ${JSON.stringify(kind)} is not in its map. ` +
                  `A discriminator value nobody declared is a guess, not a migration.`,
              );
            } else if (typeof target === "string" && MODEL_SET.has(target)) {
              const r = idMap.get(target)?.get(legacyTarget);
              if (r) {
                data[f.name] = r;
              } else {
                /*
                 * mustResolve (m2-pos, 26 Nov 2026). The default below carries an unresolved id
                 * VERBATIM and counts it, which is right for a reference the source left dangling
                 * and wrong for a NOT NULL stock column: a MongoDB ObjectId in stock_batch.item_id
                 * is a batch of nothing, and the read answers a silently emptier body. It is also
                 * what a wrong LOAD ORDER looks like - the target not loaded YET. So a column
                 * declared mustResolve stops here instead. Absent, nothing changes for any lane.
                 */
                if (spec.mustResolve)
                  throw new Error(
                    `STOP: ${opaqueKey} (${spec.by}=${kind}) = ${legacyTarget} is declared an id of ${target} and resolves to no loaded row. ` +
                      `Either the map is wrong for this value or ${target} loads after ${model}.`,
                  );
                // The target model IS in the set but this id is not in it: a dangling reference the
                // source allowed. Carried verbatim and counted, never nulled - the row is real.
                data[f.name] = value;
                bump(unresolvedDisc, `${opaqueKey}:${kind}`, model, f.name, `${target} (id not in the loaded rows)`);
              }
            } else {
              data[f.name] = value;
              bump(unresolvedDisc, `${opaqueKey}:${kind}`, model, f.name, target === null ? "(declared to have no table)" : `${target} (outside the declared set)`);
            }
            continue;
          }
          if (opaqueKey in OPAQUE && OPAQUE[opaqueKey] === null) {
            if (value !== null && value !== undefined) bump(nulled, opaqueKey, model, f.name, "(declared outside the set)");
            data[f.name] = null;
            continue;
          }
          if (opaqueKey in JSON_EMBEDDED_IDS) {
            const spec = JSON_EMBEDDED_IDS[opaqueKey];
            if (value === null) {
              data[f.name] = PostgresPrisma.JsonNull;
              continue;
            }
            if (!Array.isArray(value))
              throw new Error(`STOP: ${opaqueKey} is declared a Json ARRAY carrying ${spec.model} ids and this document holds ${typeof value}`);
            data[f.name] = value.map((el) => {
              if (el === null || typeof el !== "object" || el[spec.key] == null) return el;
              const r = idMap.get(spec.model)?.get(hex(el[spec.key]));
              if (!r)
                throw new Error(
                  `STOP: ${opaqueKey}[].${spec.key}=${hex(el[spec.key])} is declared an id of ${spec.model} and resolves to no loaded row`,
                );
              bump(jsonResolved, opaqueKey, model, f.name, spec.model);
              return { ...el, [spec.key]: r };
            });
            continue;
          }
          if (f.type === "Float") {
            data[f.name] = f.isList
              ? (value ?? []).map((x) => money(model, f.name, x))
              : money(model, f.name, value);
            continue;
          }
          const target = fks.get(f.name);
          if (target && OPAQUE[opaqueKey] !== false) {
            if (f.isList) {
              const ids = [];
              for (const raw of value ?? []) {
                const r = idMap.get(target)?.get(hex(raw));
                if (r) ids.push(r);
                else bump(nulled, opaqueKey, model, f.name, target);
              }
              data[f.name] = ids;
              continue;
            }
            if (typeof value === "string" || (value && typeof value === "object")) {
              const legacyTarget = hex(value);
              /*
               * A SELF REFERENCE (M2 worker `m2-accounting`, 25 Nov 2026). `idMap.set(model, map)`
               * runs AFTER the model's whole loop, so during that loop `idMap.get(model)` is
               * undefined and a column pointing at the model's OWN table resolved to nothing. The
               * migrator then nulled it as "target outside the set" and COUNTED the nulling - so it
               * was visible rather than silent, but it was still wrong data: this lane's
               * `JournalEntry.reversalOfId` and `.reversedById` are the reversal link between two
               * journal entries, and losing it on the PostgreSQL side would have been declared as a
               * difference in the port when it was a defect in the loader.
               *
               * `derivedId` is a pure function of (model, legacy hex), so a self reference needs no
               * map at all - only the assurance that the row it names is in this source set, which
               * is what `sourceDocs` is asked. `m2-core-manager`'s set has NO self reference in a
               * declared relation or a declared opaque column (measured), so its rows and its
               * checksums are unmoved by this.
               *
               * NOT covered: a self-referencing LIST. Neither lane's set has one; the branch above
               * would null its members and count them, which is the behaviour this comment leaves.
               */
              const resolved = legacyTarget
                ? idMap.get(target)?.get(legacyTarget) ??
                  (target === model && sourceDocs.get(model).some((d) => hex(d._id) === legacyTarget)
                    ? derivedId(model, legacyTarget)
                    : undefined)
                : null;
              if (resolved) {
                data[f.name] = resolved;
              } else if (legacyTarget) {
                // MongoDB allowed the dangling reference; PostgreSQL's foreign key will not.
                const scalar = p.fields.find((x) => x.name === f.name);
                if (scalar?.isRequired)
                  throw new Error(`STOP: ${model}.${f.name} is REQUIRED and points at ${target} ${legacyTarget}, which the source set does not hold`);
                data[f.name] = null;
                bump(nulled, opaqueKey, model, f.name, target);
              } else {
                data[f.name] = null;
              }
              continue;
            }
          }
          if (f.isList && value == null) {
            data[f.name] = [];
            continue;
          }
          data[f.name] = `${model}.${f.name}` in EMBEDDED ? rewriteEmbeddedIds(`${model}.${f.name}`, value) : value; // ticket 66
        }
        await delegate.upsert({ where: { legacyId: legacy }, create: { id, legacyId: legacy, ...data }, update: data });
        map.set(legacy, id);
      }
      idMap.set(model, map);
      report.postgresSide.counts[model] = await delegate.count();
      if (report.postgresSide.counts[model] < map.size)
        throw new Error(`the PostgreSQL side did not land: ${model} upserted ${map.size} and reads back ${report.postgresSide.counts[model]}`);
    }

    // ---- 3. the derived join tables: a MongoDB array of ObjectId, translated ------------------
    for (const [model, spec] of Object.entries(DERIVED)) {
      if (model.startsWith("$")) continue;
      if (!MODEL_SET.has(model)) continue;
      const [srcModel, srcField] = spec.from.split(".");
      const rows = [];
      for (const doc of sourceDocs.get(srcModel)) {
        const left = idMap.get(spec.leftModel)?.get(hex(doc._id));
        if (!left) continue;
        for (const raw of doc[srcField] ?? []) {
          const right = idMap.get(spec.rightModel)?.get(hex(raw));
          if (!right) {
            bump(nulled, `${model}.${spec.right}`, model, spec.right, spec.rightModel);
            continue;
          }
          rows.push({ [spec.left]: left, [spec.right]: right });
        }
      }
      for (const row of rows) {
        await pg[lower(model)].upsert({ where: { [`${spec.left}_${spec.right}`]: row }, create: row, update: {} });
      }
      report.postgresSide.counts[model] = await pg[lower(model)].count();
      report.derivedTables[model] = { from: spec.from, rows: rows.length, landed: report.postgresSide.counts[model] };
    }
  } finally {
    await pg.$disconnect();
  }

  report.unresolvedDiscriminated = [...unresolvedDisc.entries()].map(([key, v]) => ({ key, ...v })).sort((x, y) => x.key.localeCompare(y.key));
  report.jsonEmbeddedIdsResolved = [...jsonResolved.entries()].map(([key, v]) => ({ key, ...v })).sort((x, y) => x.key.localeCompare(y.key));
  if (Object.keys(EMBEDDED).length) report.embeddedIds = [...embeddedCounts.entries()].map(([column, c]) => ({ column, ...c })).sort((a, b) => a.column.localeCompare(b.column)); // ticket 66
  report.nulledForeignKeys = [...nulled.values()].sort((a, b) => `${a.model}.${a.field}`.localeCompare(`${b.model}.${b.field}`));
  report.tables = MODELS.map((m) => (m in DERIVED ? { model: m, table: pgTableOf(m), legacyIdExempt: true } : { model: m, table: pgTableOf(m) }));
  const out = `${JSON.stringify(report, null, 2)}\n`;
  if (REPORT_PATH) fs.writeFileSync(REPORT_PATH, out);
  process.stdout.write(out);
}

function bump(map, key, model, field, targetModel) {
  const prev = map.get(key);
  map.set(key, { model, field, targetModel, rows: (prev?.rows ?? 0) + 1 });
}

function databaseOf(url) {
  return url.split("?")[0].split("/").pop() || "(unknown)";
}
function redact(url) {
  return url.replace(/(:\/\/[^:/@]+:)[^@]*@/, "$1***@");
}

main().catch((e) => {
  process.stderr.write(`M2-MIGRATE FAILED: ${String(e.stack || e)}\n`);
  process.exit(1);
});
