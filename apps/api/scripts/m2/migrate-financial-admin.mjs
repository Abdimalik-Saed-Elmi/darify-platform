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
 *   node scripts/m2/migrate-core-manager.mjs --report=<path>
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
/*
 * `--set=<file>` NAMES THE DECLARED TABLE SET, and the default is core-manager's own file, so that
 * worker's command line is unchanged and its run is byte-for-byte the run it made. M2 runs one
 * worker per group of read routes and every group's closure is a different set of tables; the
 * migration ITSELF is the same migration, so the set is an argument rather than a second script.
 * Added by `m2-financial-admin` (25 November 2026), which passes
 * `--set=scripts/m2/model-set-financial-admin.json` and changes nothing else here.
 */
const SET_PATH = flag("set") || path.join(HERE, "model-set-core-manager.json");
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
 * POLYMORPHIC ID COLUMNS - a reference column whose TARGET MODEL IS DECIDED BY A SIBLING COLUMN.
 * Added by `m2-financial-admin` (25 November 2026) because the comparator found a MONEY join broken
 * without it, and the finding is worth more than the feature: `getOwnerAccountsForPayments`
 * (services/owner-ledger.service.ts:424) joins `OwnerLedgerTransaction.referenceId` to
 * `FinancialPayment.id`. Carried across untouched - the only thing a non-polymorphic migration can
 * do with it - that column still holds the MongoDB ObjectId, the `in` never matches a cuid, and
 * EVERY payment on the PostgreSQL side answered `ownerAccount: null` where MongoDB named the owner
 * and the amount credited to him. 84 of 90 payments, silently, on a read a human reads as money.
 *
 * So a lane may declare such a column by its discriminator and a target PER DISCRIMINATOR VALUE.
 * A discriminator value the declaration does not mention is a STOP, never a guess: a polymorphic
 * column is exactly where a guess would translate a row into the wrong table's id.
 */
const POLY = SET.polymorphicIdColumns ?? {};
/*
 * DEFERRED EDGES - TICKET 71, BROKEN-81-CAUSES F3. An edge of a GENUINE CYCLE has no load order:
 * `Company.currentMembershipId -> CompanyMembership` while `CompanyMembership.companyId` points
 * back and is REQUIRED. Resolved in load order, whichever model loads first has its edge silently
 * nulled. So a lane may declare such an edge BY NAME (`deferredEdges` in the model set, admitted
 * by the same name in prove-load-order.mjs): PASS 1 writes the column NULL and remembers the
 * source value; PASS 2, after EVERY model has loaded, writes the resolved id; and the loader then
 * VERIFIES each written row reads back the resolved id. A deferred value that resolves to nothing
 * in pass 2 is a STOP (exit 1), never a silent null - the whole point is that the declaration
 * replaces the silence with a verdict. A set with no `deferredEdges` key takes EXACTLY the old
 * path: nothing below runs.
 *
 * AND IT CANNOT PASS VACUOUSLY (PR #54 review round, item 4). Pass 1's `if (!(mongoName in doc))
 * continue;` precedes the deferred branch, so an ABSENT OR RENAMED source field remembered nothing,
 * pass 2 wrote nothing, and `0/0/0` satisfied "the three must agree" - a silent null with the gate
 * green, F3 all over again. A column that remembers nothing now has to prove FROM THE SOURCE that
 * there was nothing to remember (no document holds a value, and the declared field is one the
 * documents carry), or the loader STOPS.
 *
 * PLANT: `--plant-dangling-deferred=Model.column` corrupts the FIRST remembered source value for
 * that declared column to an ObjectId that names no row, so the pass-2 verification is exercised.
 * It must redden (exit 1).
 *
 * PLANT: `--plant-rename-source=Model.column` renames the MongoDB source field the declared column
 * reads, which is what the vacuity gate exists for. It must redden (exit 1).
 */
const DEFERRED_EDGES = {};
for (const [key, spec] of Object.entries(SET.deferredEdges ?? {})) {
  if (key.startsWith("$")) continue;
  DEFERRED_EDGES[key] = spec;
}
const PLANT_DANGLING = flag("plant-dangling-deferred") || null;
if (PLANT_DANGLING && !(PLANT_DANGLING in DEFERRED_EDGES)) {
  process.stderr.write(`M2-MIGRATE CANNOT-ANSWER: --plant-dangling-deferred names no declared deferred edge: ${PLANT_DANGLING}\n`);
  process.exit(2);
}
/*
 * PLANT: `--plant-rename-source=Model.column` RENAMES THE MONGODB SOURCE FIELD that a declared
 * deferred column reads, in the loaded documents, exactly as a renamed or dropped field in the
 * source would look to this loader. It exists for the VACUITY GATE in pass 2 (PR #54 review round,
 * item 4): before that gate this plant loaded CLEAN - `deferredEdges 0/0/0` agreed with itself,
 * "the three must agree" was satisfied, and the column was silently NULL. It must redden (exit 1).
 */
const PLANT_RENAME = flag("plant-rename-source") || null;
if (PLANT_RENAME && !(PLANT_RENAME in DEFERRED_EDGES)) {
  process.stderr.write(`M2-MIGRATE CANNOT-ANSWER: --plant-rename-source names no declared deferred edge: ${PLANT_RENAME}\n`);
  process.exit(2);
}
const deferredPending = []; // { model, field, legacyRow, legacyValue } remembered in pass 1, written in pass 2
let plantArmed = Boolean(PLANT_DANGLING);

/** The MongoDB field this PostgreSQL field reads from: the declared rename, or the same name. */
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

/**
 * scalar foreign key column -> target model, from the DECLARED relations only, AND ONLY WHERE THE
 * RELATION POINTS AT THE TARGET'S `id`.
 *
 * A FOREIGN KEY ONTO A NATURAL KEY IS NOT A SURROGATE ID, and this translation would get it exactly
 * wrong. Found by `m2-financial-admin`: `SubscriptionPlanFeature.featureKey` is a real relation to
 * `SubscriptionFeatureDefinition` whose `relationToFields` is `["featureKey"]`, not `["id"]` - it
 * carries `properties_buildings`, a stable natural key that is the SAME on both sides. Translated
 * through `legacy_id` like a surrogate id, it resolves to nothing; this script's first run on this
 * lane therefore stopped with `points at SubscriptionFeatureDefinition properties_buildings, which
 * the source set does not hold`, which is true but says the wrong thing about why.
 *
 * Worse is the quiet case: a natural key that happened to look like an ObjectId would have been
 * nulled (optional) or mis-resolved rather than carried, and nothing would have said so. So such a
 * relation is NOT treated as an id here, and `assertNaturalKeyRelationsDeclared` below refuses to
 * run until each one is declared in `opaqueIdColumns` as `false` - carry it across untouched.
 */
function relationForeignKeys(model) {
  const out = new Map();
  for (const f of pgModels.get(model).fields) {
    if (f.kind !== "object" || (f.relationFromFields || []).length !== 1) continue;
    const to = f.relationToFields || [];
    if (to.length === 1 && to[0] !== "id") continue; // a natural-key relation: see the note above
    out.set(f.relationFromFields[0], f.type);
  }
  return out;
}

/** Every one-column relation that points at something other than `id`, by column. */
function naturalKeyRelations(model) {
  const out = [];
  for (const f of pgModels.get(model).fields) {
    if (f.kind !== "object" || (f.relationFromFields || []).length !== 1) continue;
    const to = f.relationToFields || [];
    if (to.length === 1 && to[0] !== "id") out.push({ column: f.relationFromFields[0], target: f.type, toField: to[0] });
  }
  return out;
}

async function main() {
  const takenAt = new Date().toISOString();
  const report = {
    // The lane is read out of the SET, so a report says which table set produced it. The default
    // set carries `"lane": "m2-core-manager"`, so core-manager's own report reads exactly as before.
    gate: `${SET.lane ?? "m2-core-manager"}-migration`,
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
            `${model} cannot land without ${f.type}; add it to ${SET_PATH} or take ${model} out.`,
        );
    }
    // Every `*Id`/`*Ids` String scalar must be backed by a relation or declared, or this refuses.
    const fks = relationForeignKeys(model);
    const undeclared = p.fields
      .filter(
        (f) =>
          f.kind === "scalar" &&
          f.type === "String" &&
          /Ids?$/.test(f.name) &&
          f.name !== "legacyId" &&
          !fks.has(f.name) &&
          !(`${model}.${f.name}` in OPAQUE) &&
          !(`${model}.${f.name}` in POLY),
      )
      .map((f) => `${model}.${f.name}`);
    if (undeclared.length)
      throw new Error(`STOP: these id columns are backed by no relation and are not declared in opaqueIdColumns: ${undeclared.join(", ")}`);
    /*
     * A FOREIGN KEY ONTO A NATURAL KEY must be declared `false` - carry it across untouched - and
     * saying nothing about it is a STOP rather than a default. See relationForeignKeys's note: the
     * one in this schema is `SubscriptionPlanFeature.featureKey`, whose value (`properties_buildings`)
     * is the same string on both sides, and translating it through `legacy_id` resolves to nothing.
     * The check is here so the NEXT such relation is refused rather than quietly nulled.
     */
    /*
     * A POLYMORPHIC declaration is only honest while its discriminator exists and its targets are
     * models of this set or an explicit `null`. Both are asserted here rather than discovered when
     * a row fails to write.
     */
    for (const [key, spec] of Object.entries(POLY)) {
      const [m, field] = key.split(".");
      if (m !== model) continue;
      if (!p.fields.some((f) => f.name === field)) throw new Error(`STOP: ${key} is declared polymorphic and ${model} has no column ${field}`);
      if (!p.fields.some((f) => f.name === spec.discriminator))
        throw new Error(`STOP: ${key} is declared polymorphic on ${model}.${spec.discriminator}, which is not a column of ${model}`);
      for (const [value, target] of Object.entries(spec.targets)) {
        if (target === null) continue;
        if (!MODEL_SET.has(target))
          throw new Error(`STOP: ${key} declares ${spec.discriminator}=${value} as a ${target}, which is not in the declared set. Add it, or declare the value as null.`);
      }
    }
    for (const nk of naturalKeyRelations(model)) {
      if (OPAQUE[`${model}.${nk.column}`] === false) continue;
      throw new Error(
        `STOP: ${model}.${nk.column} is a relation to ${nk.target}.${nk.toField} - a NATURAL KEY, not an id - so it cannot be ` +
          `translated through legacy_id. Declare "${model}.${nk.column}": false in ${SET_PATH}'s opaqueIdColumns to carry it ` +
          `across untouched, which is what a natural key needs, or take ${model} out of the set.`,
      );
    }
    for (const f of p.fields) {
      if (f.type === "Float" && !VERDICTS[`${model}.${f.name}`])
        throw new Error(`STOP: ${model}.${f.name} is a Float with no verdict in ${VERDICTS_PATH}`);
      if (f.type === "Float") report.moneyFields[`${model}.${f.name}`] = { verdict: VERDICTS[`${model}.${f.name}`].verdict, scale: 1 };
    }
  }

  /*
   * A DEFERRED declaration is validated before any row moves (ticket 71): the model and target
   * must be in the set, the column must be an OPTIONAL scalar (pass 1 writes it NULL), and the
   * column's own resolution (relation or declared opaque) must agree with the declared target -
   * otherwise pass 2 would translate through the wrong table's id map.
   */
  for (const [key, spec] of Object.entries(DEFERRED_EDGES)) {
    const [m, field] = key.split(".");
    if (!MODEL_SET.has(m)) throw new Error(`STOP: deferredEdges names ${key} and ${m} is not in the declared set`);
    const scalar = pgModels.get(m).fields.find((f) => f.name === field);
    if (!scalar) throw new Error(`STOP: deferredEdges names ${key} and ${m} has no column ${field}`);
    if (scalar.isRequired) throw new Error(`STOP: deferredEdges names ${key}, which is REQUIRED - a required column cannot be written NULL in pass 1, so it cannot defer`);
    if (!MODEL_SET.has(spec?.target)) throw new Error(`STOP: deferredEdges ${key} declares target ${spec?.target}, which is not in the declared set`);
    const resolvedTarget = relationForeignKeys(m).get(field) ?? OPAQUE[key];
    if (resolvedTarget !== spec.target)
      throw new Error(`STOP: deferredEdges ${key} declares target ${spec.target} but the column resolves through ${resolvedTarget ?? "nothing"}`);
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
    if (PLANT_RENAME && PLANT_RENAME.split(".")[0] === model) {
      const was = sourceFieldOf(model, PLANT_RENAME.split(".")[1]);
      let moved = 0;
      for (const d of docs) {
        if (!(was in d)) continue;
        d[`${was}PlantedRename`] = d[was];
        delete d[was];
        moved += 1;
      }
      process.stdout.write(`# PLANT: the source field ${model}.${was} renamed to ${was}PlantedRename in ${moved} of ${docs.length} loaded document(s) before pass 1 reads them\n`);
    }
    sourceDocs.set(model, docs);
    for (const d of docs) { const h = hex(d._id); if (h && !embeddedOwner.has(h)) embeddedOwner.set(h, model); } // ticket 66
    report.sourceCounts[model] = docs.length;
    await tdb.collection(coll).deleteMany({});
    if (docs.length) await tdb.collection(coll).insertMany(docs);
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
          if (opaqueKey in OPAQUE && OPAQUE[opaqueKey] === null) {
            if (value !== null && value !== undefined) bump(nulled, opaqueKey, model, f.name, "(declared outside the set)");
            data[f.name] = null;
            continue;
          }
          /*
           * A DEFERRED EDGE (ticket 71): pass 1 writes NULL and remembers the source value; pass 2,
           * after every model has loaded, writes the resolved id and verifies it landed. Counted in
           * the report under `deferredEdges`, never under `nulledForeignKeys` - it is not lost.
           */
          if (opaqueKey in DEFERRED_EDGES) {
            let legacyTarget = hex(value);
            if (legacyTarget) {
              if (plantArmed && PLANT_DANGLING === opaqueKey) {
                plantArmed = false;
                process.stdout.write(`# PLANT: ${opaqueKey} of ${model} ${legacy} remembered as ffffffffffffffffffffffff (names no row) instead of ${legacyTarget}\n`);
                legacyTarget = "ffffffffffffffffffffffff";
              }
              deferredPending.push({ model, field: f.name, legacyRow: legacy, legacyValue: legacyTarget });
            }
            data[f.name] = null;
            continue;
          }
          if (f.type === "Float") {
            data[f.name] = f.isList
              ? (value ?? []).map((x) => money(model, f.name, x))
              : money(model, f.name, value);
            continue;
          }
          /*
           * A POLYMORPHIC reference: the target model is this document's own discriminator value.
           * See POLY above for the money join this exists for. A discriminator value the lane did
           * not declare is a STOP; a declared `null` target is nulled AND COUNTED under the
           * discriminator's own name, so the report says which kinds of reference were dropped
           * rather than only how many.
           */
          const poly = POLY[opaqueKey];
          if (poly) {
            if (value === null || value === undefined) {
              data[f.name] = null;
              continue;
            }
            const discriminator = doc[sourceFieldOf(model, poly.discriminator)];
            const key = String(discriminator);
            if (!(key in poly.targets))
              throw new Error(
                `STOP: ${opaqueKey} is polymorphic on ${poly.discriminator} and this document carries ` +
                  `${poly.discriminator}=${JSON.stringify(discriminator)}, which ${SET_PATH} does not declare a target for. ` +
                  `A polymorphic column is exactly where a guess would translate a row into the wrong table's id.`,
              );
            const polyTarget = poly.targets[key];
            if (polyTarget === null) {
              bump(nulled, `${opaqueKey} [${key}]`, model, f.name, `(${poly.discriminator}=${key}, declared outside the set)`);
              data[f.name] = null;
              continue;
            }
            const resolvedPoly = idMap.get(polyTarget)?.get(hex(value));
            if (resolvedPoly) data[f.name] = resolvedPoly;
            else {
              bump(nulled, `${opaqueKey} [${key}]`, model, f.name, `${polyTarget} (${poly.discriminator}=${key}, not loaded yet or absent)`);
              data[f.name] = null;
            }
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
              const resolved = legacyTarget ? idMap.get(target)?.get(legacyTarget) : null;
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

    // ---- 4. PASS 2 (ticket 71): the declared deferred edges, now that every model has loaded --
    if (Object.keys(DEFERRED_EDGES).length) {
      const byColumn = new Map();
      for (const key of Object.keys(DEFERRED_EDGES)) byColumn.set(key, { column: key, target: DEFERRED_EDGES[key].target, rowsHoldingValue: 0, written: 0, verified: 0 });
      const dangling = [];
      for (const p of deferredPending) {
        const key = `${p.model}.${p.field}`;
        const c = byColumn.get(key);
        c.rowsHoldingValue += 1;
        const resolved = idMap.get(DEFERRED_EDGES[key].target)?.get(p.legacyValue);
        if (!resolved) {
          dangling.push(`${key}: ${p.model} ${p.legacyRow} holds ${p.legacyValue}, which resolves to no loaded ${DEFERRED_EDGES[key].target}`);
          continue;
        }
        /*
         * An `@updatedAt` column is AUTO-BUMPED by the client on every update, which would move
         * the row's checksum on every run and break the idempotency claim (load 2 byte-identical
         * to load 1) - the harness's own cmp caught exactly that on this lane's first boot. So
         * pass 2 PINS every isUpdatedAt field to the value pass 1 landed (carried from the source).
         */
        const auto = pgModels.get(p.model).fields.filter((f) => f.isUpdatedAt).map((f) => f.name);
        const pinned = {};
        if (auto.length) {
          const cur = await pg[lower(p.model)].findUnique({ where: { legacyId: p.legacyRow }, select: Object.fromEntries(auto.map((n) => [n, true])) });
          for (const n of auto) pinned[n] = cur[n];
        }
        await pg[lower(p.model)].update({ where: { legacyId: p.legacyRow }, data: { [p.field]: resolved, ...pinned } });
        c.written += 1;
        // VERIFY: the row reads back the resolved id, from the database rather than this script's memory.
        const back = await pg[lower(p.model)].findUnique({ where: { legacyId: p.legacyRow }, select: { [p.field]: true } });
        if (back?.[p.field] !== resolved)
          throw new Error(`STOP: deferred ${key} of ${p.model} ${p.legacyRow} was written ${resolved} and reads back ${back?.[p.field]}`);
        c.verified += 1;
      }
      if (dangling.length)
        throw new Error(`STOP: ${dangling.length} deferred value(s) did not resolve in pass 2 - a dangling deferred edge is a verdict, not a null:\n  ${dangling.join("\n  ")}`);
      /*
       * A DECLARED DEFERRED COLUMN THAT REMEMBERED NOTHING IS NOT A PASS (PR #54 review round,
       * item 4), and this is F3 wearing the mechanism built to end it. Pass 1 skips any field the
       * source document does not carry - `if (!(mongoName in doc)) continue;` - and that skip
       * PRECEDES the deferred branch. So an ABSENT OR RENAMED source field remembers no rows, pass
       * 2 writes nothing, and `rowsHoldingValue 0 / written 0 / verified 0` SATISFIES "the three
       * must agree" below: a silent null with the gate green, which is exactly the failure the
       * declaration exists to stop.
       *
       * So a column that remembered nothing has to prove, FROM THE SOURCE, that there was nothing
       * to remember: not one source document may hold a value in the declared field, AND the field
       * has to be one the source documents actually carry. A field no document carries is absent or
       * renamed, and the loader stops rather than reporting a tidy 0/0/0.
       */
      for (const [key, c] of byColumn) {
        if (c.rowsHoldingValue > 0) continue;
        const [m, field] = key.split(".");
        const mongoName = sourceFieldOf(m, field);
        const docs = sourceDocs.get(m) ?? [];
        const holding = docs.filter((d) => hex(d[mongoName]) != null).length;
        const carrying = docs.filter((d) => mongoName in d).length;
        c.sourceDocuments = docs.length;
        c.sourceDocumentsCarryingTheField = carrying;
        c.sourceValuesHeld = holding;
        if (holding > 0)
          throw new Error(
            `STOP: deferred ${key} remembered 0 row(s) while the MongoDB source holds ${holding} non-null value(s) in ` +
              `${m}.${mongoName} - the loader wrote NULL and lost them. A deferred edge that remembers nothing is a silent null, not a pass.`,
          );
        if (!carrying)
          throw new Error(
            `STOP: deferred ${key} remembered 0 row(s) and NOT ONE of the ${docs.length} source ${m} document(s) carries the field ` +
              `${mongoName} - absent or renamed. A deferred edge that remembers nothing is a silent null, not a pass: fix the source ` +
              `field name (fieldRenames) or remove the deferredEdges entry.`,
          );
        process.stdout.write(
          `# deferred ${key}: 0 row(s) remembered, and the source genuinely holds none - ${carrying} of ${docs.length} ${m} document(s) carry ${mongoName}, none with a value\n`,
        );
      }
      report.deferredEdges = [...byColumn.values()].sort((a, b) => a.column.localeCompare(b.column));
      for (const c of report.deferredEdges) {
        if (c.rowsHoldingValue !== c.written || c.written !== c.verified)
          throw new Error(`STOP: deferred ${c.column}: ${c.rowsHoldingValue} value(s) remembered, ${c.written} written, ${c.verified} verified - the three must agree`);
      }
    }
  } finally {
    await pg.$disconnect();
  }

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
