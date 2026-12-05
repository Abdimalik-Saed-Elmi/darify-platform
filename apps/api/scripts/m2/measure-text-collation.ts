/*
 * Ticket 64: HOW EACH ENGINE ORDERS TEXT, measured on planted adversarial names and on the
 * fixture's own Supplier names, both directions, with a PAGE CUT - because the 2 December
 * amendment makes collation a MEMBERSHIP question, not only an order question.
 *
 * Why a plant is unavoidable: lane 51's natural fixture holds 5 Suppliers whose names differ in
 * their FIRST LETTER, so no punctuation, case or accent ever decides a comparison and the lane
 * PASSED while the three routes were held on this very cause. The order difference is only
 * expressible on values the fixture does not contain. THE PLANT IS THE POINT.
 *
 *   node scripts/m2/measure-text-collation.ts        (via ts-node, see measure-text-collation.sh)
 *
 * Environment: T64_MONGO_URL (a lane/scratch mongod - WRITTEN), T64_PG_URL (a scratch PostgreSQL
 * database carrying 0001_prisma_baseline.sql - WRITTEN), and optionally M2_SOURCE_MONGO_URI +
 * M2_SOURCE_MONGO_DB (READ ONLY: the fixture's natural Supplier names are read and never written).
 *
 * THE ARMS, each for asc AND desc:
 *   M1  MongoDB, the application's generated client (@prisma/client): supplier.findMany
 *       ({ orderBy: { name } }) - listSuppliers' own query. THE REFERENCE: this is the behaviour
 *       the migration must preserve.
 *   M2  MongoDB, the raw driver on the same collection, .sort({ name }) - so "the engine, not the
 *       client" is measured.
 *   J1  JavaScript `a < b` (UTF-16 CODE UNIT order). Recorded because the ticket and the brief
 *       both say MongoDB sorts "by code unit"; this arm is what tests that wording.
 *   J2  JavaScript CODE POINT order (surrogate pairs folded).
 *   P1  PostgreSQL, the bare generated client (node_modules/.prisma/client-postgres), the same
 *       orderBy: the DEFECT - the database collation is en_US.utf8.
 *   P2  PostgreSQL, the same client WITH the ticket-53/63 translation extension applied, which is
 *       what src/lib/prisma.ts runs: does the existing orderBy seam already reach this?
 *   P3  EXPRESSIBILITY: every shape by which a caller might ask Prisma 6.12 for a collation on an
 *       orderBy. The engine's own answer is recorded, accepted or rejected - not assumed.
 *   P4  THE FIX: the same bare-client query after `supplier.name` carries COLLATE "C"
 *       (apps/api/prisma/migrations-postgres/0003_text_collation_is_code_unit.sql's statement for
 *       this column, applied here by this script so the arm is measured, not argued).
 *
 * THE CUT: at every take: N from 1 to the row count, the ROW SET (names, unordered) of M1 and of
 * each P arm is compared. A cut that returns a different SET is a membership difference, which is
 * what `take: 500` on listSuppliers makes reachable above 500 Suppliers.
 *
 * VERDICT (the exit code; the JSON report's `verdict` says the same thing):
 *   0  P4 reproduces M1 exactly on both directions and at every cut, on the planted set AND the
 *      natural set, AND the planted set actually discriminates (P1 differs from M1) - an
 *      undiscriminating plant would make a PASS meaningless.
 *   1  it does not, with the deciding values named.
 *   2  could not answer.
 */
import path from "path";
import { MongoClient } from "mongodb";

type Dir = "asc" | "desc";
const DIRS: readonly Dir[] = ["asc", "desc"];

/*
 * THE PLANT. Every group is one adversarial class the ticket names; the fixture contains none of
 * them. `GROUP` is only documentation - the measurement is over the whole set at once, because
 * that is how a page cut sees them.
 */
const PLANTED: readonly { group: string; name: string }[] = [
  { group: "punctuation-only", name: "Al-Barakah Trading" },
  { group: "punctuation-only", name: "Al Barakah Trading" },
  { group: "punctuation-only", name: "AlBarakah Trading" },
  { group: "case-only", name: "BECO Hardware" },
  { group: "case-only", name: "Beco Hardware" },
  { group: "case-only", name: "beco Hardware" },
  { group: "leading-non-alphanumeric", name: '"Quoted" Supplies' },
  { group: "leading-non-alphanumeric", name: "_Underscore Supplies" },
  { group: "leading-non-alphanumeric", name: "&Ampersand Supplies" },
  { group: "leading-non-alphanumeric", name: "1st Choice Supplies" },
  { group: "separator-vs-letter", name: "A&B Supplies" },
  { group: "separator-vs-letter", name: "A B Supplies" },
  { group: "separator-vs-letter", name: "AB Supplies" },
  // Non-ASCII: the schema's `name String` admits any UTF-8, and MongoDB stores UTF-8 unchanged.
  { group: "non-ascii-diacritic", name: "Ömer Supplies" }, // O with diaeresis
  { group: "non-ascii-diacritic", name: "ömer Supplies" },
  { group: "non-ascii-diacritic", name: "Omer Supplies" },
  { group: "non-ascii-diacritic", name: "Oz Supplies" },
  // THE ASTRAL PAIR: U+FFFD (3 UTF-8 bytes, one UTF-16 unit) against U+1F600 (4 UTF-8 bytes, a
  // surrogate PAIR whose lead unit D83D is BELOW FFFD). Code-point order and UTF-16 code-unit
  // order DISAGREE here and nowhere else in this set, so this pair alone decides whether the
  // reference engine sorts by code point or by code unit.
  { group: "astral-vs-bmp", name: "� Replacement Supplies" },
  { group: "astral-vs-bmp", name: "😀 Emoji Supplies" },
];

const cannot = (why: string): never => {
  console.log(JSON.stringify({ verdict: "CANNOT ANSWER", reason: why }, null, 2));
  console.error(`MEASURE-TEXT-COLLATION-CANNOT-ANSWER: ${why}`);
  process.exit(2);
};

const codePoints = (s: string): number[] => Array.from(s).map((c) => c.codePointAt(0) as number);
const byCodePoint = (a: string, b: string): number => {
  const A = codePoints(a);
  const B = codePoints(b);
  for (let i = 0; i < Math.min(A.length, B.length); i++) if (A[i] !== B[i]) return A[i] - B[i];
  return A.length - B.length;
};
const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Unordered set equality over names (membership, which is what a cut decides). */
const sameSet = (a: readonly string[], b: readonly string[]): boolean => {
  if (a.length !== b.length) return false;
  const A = [...a].sort();
  const B = [...b].sort();
  return A.every((x, i) => x === B[i]);
};
const sameOrder = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/** The first index at which two orders differ, and the pair that decides it. */
const firstDisagreement = (a: readonly string[], b: readonly string[]): unknown => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return { position: i + 1, reference: a[i], other: b[i] };
  return null;
};

async function main(): Promise<void> {
  const mongoUrl = process.env.T64_MONGO_URL || cannot("T64_MONGO_URL is not set");
  const pgUrl = process.env.T64_PG_URL || cannot("T64_PG_URL is not set");
  const API_ROOT = path.resolve(__dirname, "..", "..");

  // ---- the natural names: the shared fixture is READ and never written ------------------------
  let natural: string[] = [];
  const srcUri = process.env.M2_SOURCE_MONGO_URI;
  const srcDb = process.env.M2_SOURCE_MONGO_DB;
  if (srcUri && srcDb) {
    const c = new MongoClient(srcUri, { directConnection: true });
    try {
      await c.connect();
      natural = (await c.db(srcDb).collection("Supplier").find({}, { projection: { name: 1 } }).toArray()).map((d) => String(d.name));
    } catch (e) {
      cannot(`could not READ the fixture's Supplier names: ${(e as Error).message}`);
    } finally {
      await c.close();
    }
  }

  const plantedNames = PLANTED.map((p) => p.name);
  const allNames = [...plantedNames, ...natural];
  if (new Set(allNames).size !== allNames.length) cannot("a planted name collides with a natural one; the sets must be disjoint");

  // ---- both sides loaded with THE SAME names, in the same insertion order ---------------------
  const COMPANY_ID = "t64collationcompany000000001";
  const MONGO_DB = "t64_collation_mongo";
  const MONGO_COMPANY_ID = "64c0110a7100000000000001"; // a valid ObjectId: Supplier.companyId is @db.ObjectId
  const raw = new MongoClient(mongoUrl, { directConnection: true });
  await raw.connect().catch((e) => cannot(`could not connect to T64_MONGO_URL: ${(e as Error).message}`));
  const mdb = raw.db(MONGO_DB);
  await mdb.dropDatabase();
  await mdb.collection("Supplier").insertMany(
    allNames.map((name, i) => ({
      name,
      isActive: true,
      companyId: { $oid: MONGO_COMPANY_ID } as never,
      createdAt: new Date("2026-12-03T00:00:00.000Z"),
      updatedAt: new Date("2026-12-03T00:00:00.000Z"),
    })),
  );
  // The driver does not coerce $oid in a plain insert; rewrite the field as a real ObjectId.
  const { ObjectId } = await import("mongodb");
  await mdb.collection("Supplier").updateMany({}, { $set: { companyId: new ObjectId(MONGO_COMPANY_ID) } });

  const PostgresModule = require(path.join(API_ROOT, "node_modules", ".prisma", "client-postgres"));
  const bare = new PostgresModule.PrismaClient({ datasources: { db: { url: pgUrl } } });
  /*
   * MEASURED, not assumed (and a finding in its own right): an `ALTER COLUMN ... TYPE` invalidates
   * PostgreSQL's prepared statements, and Prisma's pooled connections keep cached plans - the next
   * read on a live pool fails with SQLSTATE 0A000 "cached plan must not change result type". So the
   * collation DDL belongs in a MIGRATION applied before the application connects, which is where
   * 0003 puts it; here the pool is cycled after each DDL so the arms measure the database, not a
   * stale plan.
   */
  const rawSql = async (sql: string): Promise<void> => {
    await bare.$executeRawUnsafe(sql);
    await bare.$disconnect();
    await bare.$connect();
  };
  try {
    await rawSql(`DELETE FROM "supplier" WHERE "company_id" = '${COMPANY_ID}'`);
    await rawSql(`DELETE FROM "company" WHERE "id" = '${COMPANY_ID}'`);
    await rawSql(
      `INSERT INTO "company" ("id","name","phone","email","country","city","currency","timezone","updated_at")
       VALUES ('${COMPANY_ID}','T64 Collation','000','t64@example.invalid','SO','Mogadishu','USD','Africa/Mogadishu', now())`,
    );
    for (let i = 0; i < allNames.length; i++) {
      await bare.supplier.create({
        data: { id: `t64supplier${String(i).padStart(16, "0")}`, name: allNames[i], isActive: true, companyId: COMPANY_ID, createdAt: new Date("2026-12-03T00:00:00.000Z"), updatedAt: new Date("2026-12-03T00:00:00.000Z") },
      });
    }
  } catch (e) {
    cannot(`could not load the PostgreSQL side: ${(e as Error).message}`);
  }

  // The database's own collation, read from the server rather than assumed.
  const dbCollation = (await bare.$queryRawUnsafe(
    `select current_setting('server_version') as version, datcollate, datctype from pg_database where datname = current_database()`,
  )) as { version: string; datcollate: string; datctype: string }[];

  /*
   * THE PREMISE OF P1, ESTABLISHED RATHER THAN ASSUMED. An earlier run of this script (or of the
   * 0003 migration) leaves `supplier.name` collated "C", and a P1 arm read off such a column is
   * byte-ordered and silently agrees with P4 - which is how a first run of this script reported
   * "the plant does not discriminate". The column is therefore put back to the DATABASE DEFAULT
   * collation here, and the collation actually in force is read back and recorded.
   */
  const defaultCollation = dbCollation[0]?.datcollate;
  if (!defaultCollation) cannot("could not read the database's default collation");
  await rawSql(`ALTER TABLE "supplier" ALTER COLUMN "name" TYPE text COLLATE "${defaultCollation}"`);
  const collationOf = async (): Promise<string> => {
    const r = (await bare.$queryRawUnsafe(
      `select c.collname from pg_attribute a join pg_class t on t.oid = a.attrelid join pg_collation c on c.oid = a.attcollation where t.relname = 'supplier' and a.attname = 'name'`,
    )) as { collname: string }[];
    return String(r[0]?.collname);
  };
  const collationBeforeP1 = await collationOf();
  if (collationBeforeP1 !== defaultCollation) cannot(`supplier.name collates ${collationBeforeP1}, not the database default ${defaultCollation}: P1 would not be the pre-fix arm`);

  // ---- the arms --------------------------------------------------------------------------------
  const { PrismaClient: MongoPrismaClient } = require("@prisma/client");
  // The Prisma MongoDB connector needs the database IN the URL; the driver URL above may carry a
  // query string (replicaSet=...), so the shell driver states this one rather than it being patched.
  const mongoPrismaUrl = process.env.T64_MONGO_PRISMA_URL || cannot("T64_MONGO_PRISMA_URL is not set");
  const mongoPrisma = new MongoPrismaClient({ datasources: { db: { url: mongoPrismaUrl } } });

  const where = { companyId: MONGO_COMPANY_ID } as never;
  const read = async (client: unknown, dir: Dir, w: unknown, take?: number): Promise<string[]> => {
    const rows = (await (client as { supplier: { findMany: (a: unknown) => Promise<{ name: string }[]> } }).supplier.findMany({
      where: w,
      orderBy: { name: dir },
      ...(take === undefined ? {} : { take }),
    })) as { name: string }[];
    return rows.map((r) => r.name);
  };

  const arms: Record<string, Record<Dir, string[]>> = {};
  const note: Record<string, string> = {};

  // M1: the reference. listSuppliers' own query shape on the application's MongoDB client.
  arms.M1 = { asc: [], desc: [] };
  for (const d of DIRS) arms.M1[d] = await read(mongoPrisma, d, where).catch((e) => cannot(`M1 (MongoDB, generated client) failed: ${(e as Error).message}`));
  note.M1 = "MongoDB, @prisma/client, supplier.findMany({ orderBy: { name } }) - listSuppliers' own query. THE REFERENCE.";

  // M2: the engine itself.
  arms.M2 = { asc: [], desc: [] };
  for (const d of DIRS) {
    const rows = await mdb.collection("Supplier").find({}, { projection: { name: 1 } }).sort({ name: d === "asc" ? 1 : -1 }).toArray();
    arms.M2[d] = rows.map((r) => String(r.name));
  }
  note.M2 = "MongoDB, raw driver, .sort({ name: 1 | -1 }) - the engine, not the client.";

  // J1 / J2: the two readings of "code unit".
  arms.J1 = { asc: [...allNames].sort(byCodeUnit), desc: [...allNames].sort((a, b) => byCodeUnit(b, a)) };
  note.J1 = "JavaScript `a < b`: UTF-16 CODE UNIT order.";
  arms.J2 = { asc: [...allNames].sort(byCodePoint), desc: [...allNames].sort((a, b) => byCodePoint(b, a)) };
  note.J2 = "JavaScript CODE POINT order (surrogate pairs folded) == UTF-8 byte order.";

  // P1: the defect.
  const pgWhere = { companyId: COMPANY_ID } as never;
  arms.P1 = { asc: [], desc: [] };
  for (const d of DIRS) arms.P1[d] = await read(bare, d, pgWhere).catch((e) => cannot(`P1 failed: ${(e as Error).message}`));
  note.P1 = `PostgreSQL, bare generated client, the same orderBy. Database collation ${dbCollation[0]?.datcollate}.`;

  // P2: with the extension the application actually runs.
  const { withTranslatedFields } = require(path.join(API_ROOT, "src", "lib", "postgres-translated-fields-extension"));
  const mongoDmmf = require("@prisma/client").Prisma.dmmf.datamodel.models;
  const extended = withTranslatedFields(bare, PostgresModule.Prisma.dmmf.datamodel.models, mongoDmmf);
  arms.P2 = { asc: [], desc: [] };
  for (const d of DIRS) arms.P2[d] = await read(extended, d, pgWhere).catch((e) => cannot(`P2 failed: ${(e as Error).message}`));
  note.P2 = "PostgreSQL, the application's client (ticket 53/63 translation extension applied).";

  // P3: can a caller ask Prisma for a collation at all?
  const P3: { shape: string; accepted: boolean; error?: string }[] = [];
  const shapes: { shape: string; args: unknown }[] = [
    { shape: `orderBy: { name: { sort: "asc", collate: "C" } }`, args: { where: pgWhere, orderBy: { name: { sort: "asc", collate: "C" } } } },
    { shape: `orderBy: { name: { sort: "asc", collation: "C" } }`, args: { where: pgWhere, orderBy: { name: { sort: "asc", collation: "C" } } } },
    { shape: `orderBy: { name: "asc" }, collation: "C" (a top-level option)`, args: { where: pgWhere, orderBy: { name: "asc" }, collation: "C" } },
    { shape: `orderBy: { name: { _collate: "C", sort: "asc" } }`, args: { where: pgWhere, orderBy: { name: { _collate: "C", sort: "asc" } } } },
  ];
  for (const s of shapes) {
    try {
      await (bare as { supplier: { findMany: (a: unknown) => Promise<unknown> } }).supplier.findMany(s.args);
      P3.push({ shape: s.shape, accepted: true });
    } catch (e) {
      P3.push({ shape: s.shape, accepted: false, error: (e as Error).message.split("\n").filter((l) => l.trim()).slice(-3).join(" | ").slice(0, 400) });
    }
  }

  // P4: THE FIX. The column carries COLLATE "C"; the query is byte-for-byte P1's.
  const COLLATE_DDL = `ALTER TABLE "supplier" ALTER COLUMN "name" TYPE text COLLATE "C"`;
  let ddlError: string | null = null;
  try {
    await rawSql(COLLATE_DDL);
  } catch (e) {
    ddlError = (e as Error).message.slice(0, 500);
  }
  if (ddlError) cannot(`the COLLATE "C" DDL did not apply, so the fix arm cannot be measured: ${ddlError}`);
  const collationAfterFix = await collationOf();
  arms.P4 = { asc: [], desc: [] };
  for (const d of DIRS) arms.P4[d] = await read(bare, d, pgWhere).catch((e) => cannot(`P4 failed: ${(e as Error).message}`));
  note.P4 = `PostgreSQL, bare generated client, the SAME query, after ${COLLATE_DDL}. Column collation now: ${collationAfterFix}.`;
  // and through the application's extension, so the fix is proved on the path the app takes
  arms.P5 = { asc: [], desc: [] };
  for (const d of DIRS) arms.P5[d] = await read(extended, d, pgWhere).catch((e) => cannot(`P5 failed: ${(e as Error).message}`));
  note.P5 = "PostgreSQL, the application's client, after the COLLATE \"C\" DDL.";

  /*
   * ---- THE CTYPE ARMS, added by PR #61's review, and they FALSIFY THE FIX'S OWN INVARIANT ------
   *
   * PR #61 asserted that `COLLATE "C"` "can only remove a difference between the two arms, never
   * add one", and all eight arms above are ORDERING arms, so nothing tested it. It is false.
   * `ILIKE` and `lower()`/`upper()` fold case through the collation's CTYPE, and C's ctype folds
   * ASCII only - so a case-insensitive search over accented text STOPS agreeing with MongoDB, which
   * does fold it. These arms measure that in both collations and on both engines, with the planted
   * diacritic names, so the invariant is tested rather than asserted. An invariant that is not
   * measured must not be written as one.
   */
  const SEARCH = "öm"; // "öm": matches "Ömer Supplies" only if the engine folds Ö/ö
  const ASCII_SEARCH = "om"; // the control: ASCII folding, which C's ctype DOES do
  const insensitive = async (client: unknown, w: unknown, needle: string): Promise<string[]> => {
    const rows = (await (client as { supplier: { findMany: (a: unknown) => Promise<{ name: string }[]> } }).supplier.findMany({
      where: { ...(w as object), name: { contains: needle, mode: "insensitive" } },
      orderBy: { name: "asc" },
    })) as { name: string }[];
    return rows.map((x) => x.name).sort();
  };
  const ctypeProbe = async (): Promise<Record<string, unknown>> => {
    const q = (await bare.$queryRawUnsafe(
      `select ('Ä' collate "${defaultCollation}") ILIKE ('ä' collate "${defaultCollation}") as ilike_locale,
              ('Ä' collate "C") ILIKE ('ä' collate "C")                                   as ilike_c,
              lower('ÄÉÖ' collate "${defaultCollation}")                             as lower_locale,
              lower('ÄÉÖ' collate "C")                                               as lower_c,
              ('A' collate "C") ILIKE ('a' collate "C")                                             as ilike_c_ascii,
              ('Ä' collate "C") = ('Ä' collate "C")                                       as equality_c,
              ('Ä' collate "C") LIKE 'Ä'                                                  as like_c`,
    )) as Record<string, unknown>[];
    return q[0] ?? {};
  };

  // The column is collated "C" at this point: the FIXED state.
  const ctypeC = await ctypeProbe();
  const searchFixed = { postgres: await insensitive(bare, pgWhere, SEARCH), postgresAscii: await insensitive(bare, pgWhere, ASCII_SEARCH) };
  const searchMongo = { mongo: await insensitive(mongoPrisma, where, SEARCH), mongoAscii: await insensitive(mongoPrisma, where, ASCII_SEARCH) };
  // and the PRE-FIX state, for the same two searches
  await rawSql(`ALTER TABLE "supplier" ALTER COLUMN "name" TYPE text COLLATE "${defaultCollation}"`);
  const ctypeLocale = await ctypeProbe();
  const searchLocale = { postgres: await insensitive(bare, pgWhere, SEARCH), postgresAscii: await insensitive(bare, pgWhere, ASCII_SEARCH) };
  await rawSql(COLLATE_DDL); // back to the fixed state for the cut arms below

  const ctype = {
    databaseCtype: dbCollation[0]?.datctype ?? null,
    probeUnderLocaleColumn: ctypeLocale,
    probeUnderCColumn: ctypeC,
    insensitiveSearch: {
      needle: SEARCH,
      asciiControlNeedle: ASCII_SEARCH,
      mongoReference: searchMongo.mongo,
      postgresLocale: searchLocale.postgres,
      postgresCollateC: searchFixed.postgres,
      mongoReferenceAscii: searchMongo.mongoAscii,
      postgresLocaleAscii: searchLocale.postgresAscii,
      postgresCollateCAscii: searchFixed.postgresAscii,
    },
  };

  // ---- THE CUT: membership at every take: N ---------------------------------------------------
  const cuts: { take: number; p1SameSet: boolean; p4SameSet: boolean; p1OnlyOnMongo?: string[]; p1OnlyOnPostgres?: string[] }[] = [];
  for (let take = 1; take <= allNames.length; take++) {
    const m = await read(mongoPrisma, "asc", where, take);
    // The column carries COLLATE "C" at this point, so this pass measures the FIXED arm; p1SameSet
    // is filled by the second pass below, with the column put back under the locale.
    const p4 = await read(bare, "asc", pgWhere, take);
    const row: (typeof cuts)[number] = { take, p1SameSet: true, p4SameSet: sameSet(m, p4) };
    cuts.push(row);
  }
  // P1's cuts must be measured BEFORE the DDL; redo them against a locale-collated copy.
  await rawSql(`ALTER TABLE "supplier" ALTER COLUMN "name" TYPE text COLLATE "en_US.utf8"`);
  for (const row of cuts) {
    const m = await read(mongoPrisma, "asc", where, row.take);
    const p1 = await read(bare, "asc", pgWhere, row.take);
    row.p1SameSet = sameSet(m, p1);
    if (!row.p1SameSet) {
      row.p1OnlyOnMongo = m.filter((n) => !p1.includes(n));
      row.p1OnlyOnPostgres = p1.filter((n) => !m.includes(n));
    }
  }
  await rawSql(COLLATE_DDL); // leave the database in the fixed state

  // ---- the natural set alone: does the fixture discriminate at all? ---------------------------
  const naturalOnly = {
    count: natural.length,
    names: [...natural].sort(byCodePoint),
    localeEqualsCodePoint:
      natural.length === 0 ||
      sameOrder(
        [...natural].sort(byCodePoint),
        arms.P1.asc.filter((n) => natural.includes(n)),
      ),
  };

  // ---- the verdict -----------------------------------------------------------------------------
  const findings: string[] = [];
  const checks: { name: string; pass: boolean; detail?: unknown }[] = [];

  checks.push({ name: "M2 (the engine) agrees with M1 (the client) on both directions", pass: DIRS.every((d) => sameOrder(arms.M1[d], arms.M2[d])) });
  checks.push({
    name: "THE PLANT DISCRIMINATES: P1 (en_US.utf8) differs from M1 on both directions",
    pass: DIRS.every((d) => !sameOrder(arms.M1[d], arms.P1[d])),
    detail: { asc: firstDisagreement(arms.M1.asc, arms.P1.asc), desc: firstDisagreement(arms.M1.desc, arms.P1.desc) },
  });
  checks.push({ name: "P2 == P1: the existing orderBy seam does NOT reach collation", pass: DIRS.every((d) => sameOrder(arms.P1[d], arms.P2[d])) });
  checks.push({ name: "P3: no Prisma 6.12 orderBy shape accepts a collation", pass: P3.every((p) => !p.accepted), detail: P3 });
  checks.push({
    name: 'P4 (COLLATE "C") reproduces M1 EXACTLY on both directions',
    pass: DIRS.every((d) => sameOrder(arms.M1[d], arms.P4[d])),
    detail: { asc: firstDisagreement(arms.M1.asc, arms.P4.asc), desc: firstDisagreement(arms.M1.desc, arms.P4.desc) },
  });
  checks.push({ name: "P5: the same through the application's extension", pass: DIRS.every((d) => sameOrder(arms.M1[d], arms.P5[d])) });
  checks.push({
    name: "THE CUT: at some take: N the locale arm returns a DIFFERENT ROW SET than MongoDB",
    pass: cuts.some((c) => !c.p1SameSet),
    detail: cuts.filter((c) => !c.p1SameSet).slice(0, 5),
  });
  checks.push({ name: 'THE CUT, FIXED: at EVERY take: N the COLLATE "C" arm returns MongoDB\'s row SET', pass: cuts.every((c) => c.p4SameSet) });
  /*
   * THE CTYPE CHECKS. These do not assert that the fix is harmless - they assert the OPPOSITE, in
   * the exact shape the review measured, so that the regression is a committed fact of this
   * ticket's own measurement and not something a reader has to take on trust.
   */
  checks.push({
    name: "CTYPE: en_US.utf8 folds non-ASCII case and COLLATE \"C\" does NOT (ILIKE and lower both)",
    pass:
      ctype.probeUnderLocaleColumn.ilike_locale === true &&
      ctype.probeUnderLocaleColumn.ilike_c === false &&
      String(ctype.probeUnderLocaleColumn.lower_locale) === "äéö" &&
      String(ctype.probeUnderLocaleColumn.lower_c) === "ÄÉÖ",
    detail: ctype.probeUnderCColumn,
  });
  checks.push({
    name: "CTYPE: equality, LIKE and ASCII folding are UNAFFECTED by COLLATE \"C\"",
    pass: ctype.probeUnderCColumn.equality_c === true && ctype.probeUnderCColumn.like_c === true && ctype.probeUnderCColumn.ilike_c_ascii === true,
  });
  checks.push({
    name: "THE REGRESSION THIS FIX INTRODUCES: an insensitive search over an accented name AGREED with MongoDB before the DDL and DISAGREES after it",
    pass:
      sameSet(ctype.insensitiveSearch.mongoReference, ctype.insensitiveSearch.postgresLocale) &&
      !sameSet(ctype.insensitiveSearch.mongoReference, ctype.insensitiveSearch.postgresCollateC),
    detail: ctype.insensitiveSearch,
  });
  checks.push({
    name: "THE ASCII CONTROL: the same search spelled in ASCII agrees on all three arms, so it is the CTYPE and not the search that moved",
    pass:
      sameSet(ctype.insensitiveSearch.mongoReferenceAscii, ctype.insensitiveSearch.postgresLocaleAscii) &&
      sameSet(ctype.insensitiveSearch.mongoReferenceAscii, ctype.insensitiveSearch.postgresCollateCAscii),
    detail: { ascii: ctype.insensitiveSearch.mongoReferenceAscii },
  });
  checks.push({
    name: "MongoDB sorts by CODE POINT (J2), not by UTF-16 CODE UNIT (J1)",
    pass: DIRS.every((d) => sameOrder(arms.M1[d], arms.J2[d])) && !sameOrder(arms.M1.asc, arms.J1.asc),
    detail: { j1_vs_m1_asc: firstDisagreement(arms.M1.asc, arms.J1.asc), j2_equals_m1: DIRS.every((d) => sameOrder(arms.M1[d], arms.J2[d])) },
  });
  if (!naturalOnly.localeEqualsCodePoint) findings.push("the natural fixture names DO discriminate - the plant was not strictly necessary");
  else findings.push(`the ${naturalOnly.count} natural fixture Supplier names order IDENTICALLY under both collations: the plant is what makes the difference expressible`);

  const failed = checks.filter((c) => !c.pass);
  const verdict = failed.length === 0 ? "PASS" : "FAIL";
  const report = {
    verdict,
    ticket: "64",
    measuredAt: new Date().toISOString(),
    postgres: dbCollation[0] ?? null,
    columnCollation: { beforeP1: collationBeforeP1, afterTheFix: collationAfterFix },
    ctype,
    mongo: { url: `${mongoUrl}/${MONGO_DB}`, suppliers: allNames.length },
    plantedGroups: PLANTED.reduce<Record<string, string[]>>((acc, p) => ((acc[p.group] ??= []).push(p.name), acc), {}),
    naturalSet: naturalOnly,
    armNotes: note,
    arms,
    prismaExpressibility: P3,
    cuts,
    checks,
    findings,
    failed: failed.map((f) => f.name),
  };
  console.log(JSON.stringify(report, null, 2));
  await mongoPrisma.$disconnect();
  await bare.$disconnect();
  await raw.close();
  if (verdict === "FAIL") {
    console.error(`MEASURE-TEXT-COLLATION-FAIL: ${failed.map((f) => f.name).join("; ")}`);
    process.exit(1);
  }
  console.error("MEASURE-TEXT-COLLATION-PASS");
  process.exit(0);
}

main().catch((e) => cannot(`${(e as Error).stack ?? (e as Error).message}`));
