#!/usr/bin/env node
/*
 * TICKET 85, STEP 2: DO THE BY-NAME-BAND COLUMNS ORDER IDENTICALLY UNDER THE DATABASE COLLATION
 * AND UNDER `COLLATE "C"` ON THE REAL DATA?
 *
 * Ticket 64's split left nine "by-name-only" columns on the database collation (`en_US.utf8`)
 * instead of byte order (`COLLATE "C"`, which is MongoDB's order: MongoDB compares strings by their
 * UTF-8 bytes, i.e. by code point). The ticket says six of them are read by COVERED routes; step 3's
 * narrowing (narrow-by-name-band-routes.ts) found ALL NINE are, so all nine are measured here. The
 * exposure is ORDER, plus MEMBERSHIP for core_persons.name, whose read is a `take` (top-N) that
 * ticket 64's sweep recorded as not paged. Those routes pass today, which says the fixture's values
 * do not exercise the difference - but a pass is not a measurement of WHY. This probe is the
 * measurement, after the `invoice.invoice_number` precedent (prove-invoice-number-shape.mjs).
 *
 * FOR EACH COLUMN, over EVERY document of its collection (soft-deleted and inactive included: a
 * route can be asked for inactive rows, and a restored row sorts like any other):
 *   1. the distinct non-null values, ordered by PostgreSQL under the database collation AND under
 *      `COLLATE "C"`, in a TEMP table of a scratch database whose collation is the lanes' collation.
 *      ARE THE TWO SEQUENCES IDENTICAL? That is the decisive question.
 *   2. MongoDB's own order (`find().sort({name: 1})`), as a check that "C" IS Mongo's order here.
 *   3. if the two PostgreSQL orders differ: EVERY value pair they order oppositely, and the routes
 *      that read the column (from the narrowed attribution, step 3 of the ticket).
 *   4. WHY they agree when they do: each adjacent pair in "C" order with its DECISIVE character pair
 *      (the first position where they differ). If every adjacent pair of the "C" sequence is also in
 *      order under the database collation, the two total orders coincide on the set (transitivity),
 *      and the classification of the decisive pairs says why (e.g. both upper-case letters, no
 *      ignorable punctuation or space before the difference, all ASCII).
 *
 * Agreement on the full value set implies agreement on every subset, so it covers every
 * company-scoped, filtered or `includeInactive` read of the column.
 *
 * READ-ONLY on MongoDB: one `find` per collection. On PostgreSQL it writes only TEMP tables, in a
 * database it refuses to use unless its name starts `t85_`, so the shared lane databases cannot be
 * the target.
 *
 * EXIT CODE IS THE VERDICT (over all NINE band columns): 0 = all order identically under both collations; 1 = measured, and
 * at least one differs (the JSON names every pair); 2 = could not answer, which includes a
 * --lane-prefixes run in which any lane could not be read (a partial read is never a PASS).
 *
 * Usage: node scripts/m2/prove-by-name-band-collation.mjs --mongo=<url> --db=<name> \
 *          --pg=<postgresql url of a t85_* database> [--routes=<narrowed routes json>] [--out=<file>]
 *          [--lane-prefixes=m2_,rrw_]
 *
 * --lane-prefixes (optional, READ-ONLY): also read the distinct values of the same columns from every
 * database on the scratch server whose name starts with one of the prefixes, in a READ ONLY
 * transaction, and merge them into the measured set with their provenance. A lane's PostgreSQL side
 * holds values its own write routes created (e.g. an Association's money Account) which the Mongo
 * fixture does not; a GET compared after those writes sorts them too. It also records each lane
 * column's ACTUAL collation from information_schema, so "these columns are on the database default"
 * is read from the lanes rather than from the migrations.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";

const require = createRequire(import.meta.url);
const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const arg = (n) => {
  const a = process.argv.find((x) => x.startsWith(`--${n}=`));
  return a ? a.slice(n.length + 3) : null;
};
const MONGO = arg("mongo");
const DB = arg("db");
const PG = arg("pg");
const ROUTES = arg("routes");
const OUT = arg("out");
const LANE_PREFIXES = (arg("lane-prefixes") ?? "").split(",").filter(Boolean);
/** the collation every lane database was created with, measured from pg_database on 5 Dec */
const LANE_COLLATION = "en_US.utf8";

const COLUMNS = [
  { column: "account.name", collection: "Account", table: "account" },
  { column: "allowance.name", collection: "Allowance", table: "allowance" },
  { column: "company.name", collection: "Company", table: "company" },
  { column: "deduction.name", collection: "Deduction", table: "deduction" },
  { column: "designation.name", collection: "Designation", table: "designation" },
  { column: "expense_category.name", collection: "ExpenseCategory", table: "expense_category" },
  // The three ticket 85 called "serve no route". Step 3's narrowing (narrow-by-name-band-routes.ts)
  // found each read by a COVERED GET: their sites sit in service files, which handler-name -> file
  // attribution cannot see. So they are measured too; the brief's six are flagged as such.
  { column: "assoc_associations.name", collection: "assoc_associations", table: "assoc_associations", extra: true },
  { column: "core_persons.name", collection: "core_persons", table: "core_persons", extra: true },
  { column: "subscription_plan.name", collection: "SubscriptionPlan", table: "subscription_plan", extra: true },
];

const emit = (report, code) => {
  const text = JSON.stringify(report, null, 2) + "\n";
  process.stdout.write(text);
  if (OUT) fs.writeFileSync(OUT, text);
  return code;
};
const redact = (u) => String(u).replace(/:\/\/[^/@:]+:[^/@]*@/, "://***:***@");

const classify = (ch) =>
  ch === undefined ? "end-of-string"
  : /[A-Z]/.test(ch) ? "upper"
  : /[a-z]/.test(ch) ? "lower"
  : /[0-9]/.test(ch) ? "digit"
  : ch === " " ? "space"
  : /[\x21-\x7e]/.test(ch) ? "punctuation"
  : "non-ascii";

/** a, b in "C" order; the decisive position and what decides it */
function decisive(a, b) {
  const ca = [...a];
  const cb = [...b];
  let i = 0;
  while (i < ca.length && i < cb.length && ca[i] === cb[i]) i++;
  const prefix = ca.slice(0, i).join("");
  const kinds = [classify(ca[i]), classify(cb[i])];
  // The case where a locale collation and byte order provably agree on this pair: the decisive
  // characters are two letters of the SAME case or two digits, and nothing before them is
  // ignorable at the primary level (space/punctuation) or non-ASCII.
  const ignorableBefore = /[^0-9A-Za-z]/.test(prefix);
  const sameClass = kinds[0] === kinds[1] && ["upper", "lower", "digit"].includes(kinds[0]);
  return {
    a, b, at: i, chars: [ca[i] ?? null, cb[i] ?? null], kinds,
    ignorableOrNonAsciiBeforeIt: ignorableBefore,
    agreementIsStructural: sameClass && !ignorableBefore && !/[^\x20-\x7e]/.test(a + b),
  };
}

let code = 2;
const mongo = MONGO ? new MongoClient(MONGO, { directConnection: true }) : null;
let pg = null;
try {
  if (!MONGO || !DB || !PG) {
    code = emit({ verdict: "CANNOT ANSWER", reason: "--mongo, --db and --pg are required" }, 2);
    throw null;
  }
  const pgDb = new URL(PG).pathname.replace(/^\//, "");
  if (!pgDb.startsWith("t85_")) {
    code = emit({ verdict: "CANNOT ANSWER", reason: `refusing PostgreSQL database '${pgDb}': only a t85_* scratch database may be written, even with TEMP tables` }, 2);
    throw null;
  }
  const routeMap = ROUTES && fs.existsSync(ROUTES) ? JSON.parse(fs.readFileSync(ROUTES, "utf8")) : null;
  const routesOf = (col) => routeMap?.perColumn?.find((c) => c.column === col)?.narrowedGetRoutes ?? null;

  const Postgres = require(path.join(API, "node_modules", ".prisma", "client-postgres"));
  pg = new Postgres.PrismaClient({ datasources: { db: { url: PG } } });
  const [dbinfo] = await pg.$queryRawUnsafe(
    `select datname, datcollate, datctype, datlocprovider::text as provider from pg_database where datname = current_database()`,
  );
  if (dbinfo.datcollate !== LANE_COLLATION) {
    code = emit({ verdict: "CANNOT ANSWER", reason: `scratch database collates '${dbinfo.datcollate}', not the lanes' '${LANE_COLLATION}': it would measure the wrong order`, dbinfo }, 2);
    throw null;
  }

  /* ---- optional: the lanes' own values and column collations, read-only ---- */
  const laneValues = new Map(COLUMNS.map((c) => [c.column, new Map()])); // value -> [lane dbs]
  const laneColumnCollations = {};
  const laneReadFailures = [];
  let lanesRead = 0;
  if (LANE_PREFIXES.length) {
    const dbs = (await pg.$queryRawUnsafe(`select datname from pg_database where not datistemplate order by 1`))
      .map((r) => r.datname)
      .filter((d) => LANE_PREFIXES.some((p) => d.startsWith(p)));
    for (const d of dbs) {
      const u = new URL(PG);
      u.pathname = `/${d}`;
      const lane = new Postgres.PrismaClient({ datasources: { db: { url: u.toString() } } });
      try {
        await lane.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(`set transaction read only`);
          const cols = await tx.$queryRawUnsafe(
            `select table_name, coalesce(collation_name, '(database default)') as collation from information_schema.columns where table_schema = 'public' and column_name = 'name' and table_name = any($1::text[])`,
            COLUMNS.map((c) => c.table),
          );
          for (const r of cols) {
            const k = `${r.table_name}.name`;
            (laneColumnCollations[k] ??= {})[r.collation] = (laneColumnCollations[k]?.[r.collation] ?? 0) + 1;
            const vals = await tx.$queryRawUnsafe(`select distinct name from "${r.table_name}" where name is not null`);
            for (const { name } of vals) {
              const m = laneValues.get(k);
              if (!m.has(name)) m.set(name, []);
              m.get(name).push(d);
            }
          }
        }, { timeout: 120000, maxWait: 60000 }); // a loaded server (a 20-lane wave) took >5 s, Prisma's default
        lanesRead++;
      } catch (e) {
        laneReadFailures.push({ db: d, why: String(e?.message ?? e).trim().split(String.fromCharCode(10)).slice(-1)[0] });
      } finally {
        await lane.$disconnect().catch(() => {});
      }
    }
    if (lanesRead === 0) {
      code = emit({ verdict: "CANNOT ANSWER", reason: `--lane-prefixes=${LANE_PREFIXES} matched no readable database`, laneReadFailures }, 2);
      throw null;
    }
  }

  await mongo.connect();
  const mdb = mongo.db(DB);
  const perColumn = [];
  for (const c of COLUMNS) {
    const docs = await mdb.collection(c.collection).find({}, { projection: { name: 1 } }).toArray();
    const mongoSorted = (await mdb.collection(c.collection).find({}, { projection: { name: 1 } }).sort({ name: 1, _id: 1 }).toArray())
      .map((d) => d.name)
      .filter((v) => typeof v === "string");
    const nonString = docs.filter((d) => typeof d.name !== "string").map((d) => ({ id: String(d._id), name: d.name ?? null }));
    const fixtureDistinct = [...new Set(docs.map((d) => d.name).filter((v) => typeof v === "string"))];
    const onlyInLanes = [...laneValues.get(c.column).entries()]
      .filter(([v]) => !fixtureDistinct.includes(v))
      .map(([value, dbs]) => ({ value, lanes: dbs.length, firstLanes: dbs.slice(0, 5) }));
    const distinct = [...fixtureDistinct, ...onlyInLanes.map((x) => x.value)];
    const mongoDistinct = [...new Set(mongoSorted)];

    const tmp = `t85_${c.table}`;
    await pg.$executeRawUnsafe(`drop table if exists pg_temp.${tmp}`);
    // no COLLATE clause: the column takes the database default, exactly as the six real columns do
    await pg.$executeRawUnsafe(`create temp table ${tmp} (name text)`);
    for (const v of distinct) await pg.$executeRawUnsafe(`insert into ${tmp}(name) values ($1)`, v);
    const [{ collation }] = await pg.$queryRawUnsafe(
      `select coalesce(c.collname, '(database default)') as collation from pg_attribute a left join pg_collation c on c.oid = a.attcollation and a.attcollation <> 100 where a.attrelid = 'pg_temp.${tmp}'::regclass and a.attname = 'name'`,
    );
    const byDefault = (await pg.$queryRawUnsafe(`select name from ${tmp} order by name`)).map((r) => r.name);
    const byC = (await pg.$queryRawUnsafe(`select name from ${tmp} order by name collate "C"`)).map((r) => r.name);
    await pg.$executeRawUnsafe(`drop table pg_temp.${tmp}`);

    const identical = JSON.stringify(byDefault) === JSON.stringify(byC);
    const posD = new Map(byDefault.map((v, i) => [v, i]));
    const differingPairs = [];
    for (let i = 0; i < byC.length; i++)
      for (let j = i + 1; j < byC.length; j++)
        if (posD.get(byC[i]) > posD.get(byC[j])) differingPairs.push({ underC: [byC[i], byC[j]], underDatabaseCollation: [byC[j], byC[i]] });
    const adjacent = byC.slice(1).map((b, i) => decisive(byC[i], b));

    perColumn.push({
      column: c.column,
      inTheBriefsSix: !c.extra,
      mongoCollection: c.collection,
      documents: docs.length,
      fixtureDistinctValues: fixtureDistinct.length,
      valuesOnlyInLaneDatabases: onlyInLanes,
      nonStringNames: nonString,
      distinctValues: distinct.length,
      temptableColumnCollation: collation,
      orderUnderDatabaseCollation: byDefault,
      orderUnderC: byC,
      mongoOwnOrder: mongoDistinct,
      // over the FIXTURE's values: lane-only values are not in Mongo to be sorted there
      cEqualsMongoOwnOrder: JSON.stringify(byC.filter((v) => fixtureDistinct.includes(v))) === JSON.stringify(mongoDistinct),
      ordersIdentical: identical,
      differingPairs,
      routesTheDifferenceWouldReach: identical ? [] : (routesOf(c.column) ?? "(pass --routes=<narrowed json> to name them)"),
      why: {
        allAscii: distinct.every((v) => !/[^\x20-\x7e]/.test(v)),
        valuesWithSpaceOrPunctuation: distinct.filter((v) => /[^0-9A-Za-z]/.test(v)),
        valuesStartingLowerCase: distinct.filter((v) => /^[a-z]/.test(v)),
        caseOnlyDistinctions: distinct.filter((v, i) => distinct.some((w, j) => j !== i && w !== v && w.toLowerCase() === v.toLowerCase())),
        punctuationOrSpaceOnlyDistinctions: distinct.filter((v, i) => distinct.some((w, j) => j !== i && w !== v && w.replace(/[^0-9A-Za-z]/g, "").toLowerCase() === v.replace(/[^0-9A-Za-z]/g, "").toLowerCase())),
        adjacentPairsInCOrder: adjacent,
        everyAdjacentPairStructurallyAgrees: adjacent.every((p) => p.agreementIsStructural),
        vacuous: distinct.length < 2,
      },
    });
  }

  const anyDiffers = perColumn.some((c) => !c.ordersIdentical);
  const anyMongoMismatch = perColumn.some((c) => !c.cEqualsMongoOwnOrder);
  // A lane that could not be read is a PARTIAL read: the measured set may lack its values, so it can
  // never be a PASS (the coverage gate's rule, exit 3 there; 2 here).
  const partial = laneReadFailures.length > 0;
  const verdict = anyDiffers ? "FAIL" : partial ? "CANNOT ANSWER (partial lane read)" : "PASS";
  code = emit(
    {
      ticket: 85,
      probe: "the nine by-name-band columns (the brief's six and the three step 3 found on covered GETs) order identically under the database collation and under COLLATE \"C\" (MongoDB's order) on the fixture's real values",
      mongoUrl: redact(MONGO),
      db: DB,
      pg: { url: redact(PG), ...dbinfo, laneCollation: LANE_COLLATION },
      lanes: LANE_PREFIXES.length ? { prefixes: LANE_PREFIXES, read: lanesRead, failures: laneReadFailures, columnCollationsFound: laneColumnCollations } : null,
      columns: perColumn.length,
      theBriefsSixOrderIdentically: perColumn.filter((c) => c.inTheBriefsSix).every((c) => c.ordersIdentical),
      columnsWhoseOrdersDiffer: perColumn.filter((c) => !c.ordersIdentical).map((c) => c.column),
      columnsVacuouslyIdentical: perColumn.filter((c) => c.why.vacuous).map((c) => c.column),
      cOrderEqualsMongoOrderInEveryColumn: !anyMongoMismatch,
      perColumn,
      verdict,
    },
    anyDiffers ? 1 : partial ? 2 : 0,
  );
} catch (e) {
  if (e !== null) {
    console.error(String(e?.stack ?? e));
    code = emit({ verdict: "CANNOT ANSWER", reason: String(e?.message ?? e).split("\n")[0] }, 2);
  }
}
await mongo?.close().catch(() => {});
await pg?.$disconnect().catch(() => {});
process.exit(code);
