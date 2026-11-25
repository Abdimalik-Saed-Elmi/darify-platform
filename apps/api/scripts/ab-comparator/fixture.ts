/*
 * THE A/B COMPARISON'S DECLARED STARTING POINT, loaded onto both sides from ONE source.
 *
 * Ticket 21: "Each side's state is reset to the same declared starting point before each
 * comparison ... The reset is asserted to have landed, by a count read back from the database,
 * before any request is sent." Ticket 21 prefers the demo seed (ADR-055); this milestone has no
 * seeded PostgreSQL yet, and M1b (Lane 2) is the thing that will produce one. So the declared
 * starting point for M1c is stated here instead, in full:
 *
 *   THE COMPANY -> BUILDING -> UNIT AGGREGATE OF ONE SOURCE MONGO DATABASE, AND NOTHING ELSE,
 *   plus UnitType, because the aggregate's unit reads include `unitTypeCatalog`.
 *
 * Both sides are loaded from that one source, in one run:
 *   - the MongoDB side is an exact document copy into its own database, `_id`s preserved;
 *   - the PostgreSQL side is the same rows with `cuid()` ids and `legacy_id` = the Mongo `_id`,
 *     which is what lets the comparator resolve an id instead of erasing it.
 *
 * It writes to ITS OWN two databases and never to the source, because another lane is working in
 * the source and because M1c's plant mutates a database.
 *
 * WHAT THIS IS NOT. It is not the data migration (M1b) and must not be mistaken for it: it has no
 * idempotency claim, no checksums, and it transforms no money - every Float is copied across
 * unchanged, which is the only treatment MONEY-VERDICTS.md's 169 verdicts permit without a
 * conversion ticket. It exists so that M1c can be run before M1b lands, and the comparator takes
 * both sides' connection strings from the environment so it can be pointed at M1b's output instead.
 *
 * DECLARED REDUCTIONS, because the fixture decides what the comparison can prove:
 *   - Lease is NOT loaded, so `occupancy`/`status` are derived from zero leases on both sides. The
 *     derived-occupancy path is exercised and proved equal, its lease-bearing branches are not.
 *   - StaffAssignment, Document, Facility, Ownership and User are NOT loaded, so the building
 *     reads' `staffAssignments`, `documents`, `facility` and owner counts are empty/zero on both
 *     sides and are proved equal while empty.
 *   - A scalar foreign key whose target row is outside the fixture is set to NULL on the PostgreSQL
 *     side, because PostgreSQL has real foreign keys and MongoDB did not. Every one is reported by
 *     field name and row count in this loader's own report, and any that reaches a response body is
 *     a difference the comparator must have declared.
 */
import crypto from "crypto";
import path from "path";
import { MongoClient } from "mongodb";
import { PrismaClient as MongoPrismaClient } from "@prisma/client";

const API_ROOT = path.resolve(__dirname, "..", "..");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient: PostgresPrismaClient, Prisma: PostgresPrisma } = require(
  path.join(API_ROOT, "node_modules", ".prisma", "client-postgres"),
) as { PrismaClient: new (o: unknown) => never; Prisma: { dmmf: { datamodel: { models: DmmfModel[] } } } };

type DmmfField = {
  name: string;
  kind: "scalar" | "object" | "enum" | "unsupported";
  type: string;
  isList: boolean;
  isRequired: boolean;
  relationFromFields?: string[];
  relationToFields?: string[];
};
type DmmfModel = { name: string; dbName?: string | null; fields: DmmfField[] };

/** The fixture, in load order: a parent before anything that points at it. */
export const FIXTURE_MODELS = ["Company", "Building", "UnitType", "Unit"] as const;

/*
 * THE OPAQUE ID COLUMNS, AND THE FINDING THAT MADE THIS LIST EXIST (25 November 2026, M1c).
 *
 * The first run of this loader translated every id that a DECLARED RELATION backs, taking the
 * relation list out of the generated client's DMMF, and it was wrong: it left
 * `building.company_id` holding the MongoDB ObjectId, because
 *
 *     // Opaque Company id: no declared relation, so core depends on nothing (brief 6, ADR-019).
 *     companyId String @map("company_id")        (schema.postgres.prisma, Building:35-36)
 *
 * has no `@relation`, therefore no foreign key in PostgreSQL, therefore nothing for a
 * relation-driven translation to find. The visible result was a route answering `200 {"data":[]}`
 * -- a successful-looking empty list -- because the handler scopes by `companyId` and no row
 * matched. THAT IS THE FAILURE SHAPE A DATA MIGRATION HAS TO FEAR: not an error, a silent empty
 * answer. It is written down here for M1b: a denormalised `company_id` has to be remapped BY
 * DECLARATION, because nothing in the schema says it is an id at all.
 *
 * So every scalar whose name ends in `Id` and which no relation backs must appear in this map, by
 * name, or the loader refuses to load the model. `null` means "its target is outside the fixture,
 * so the column is nulled and counted". Nothing is guessed from a name.
 */
export const OPAQUE_ID_COLUMNS: Record<string, string | null> = {
  "Building.companyId": "Company",
  // Phase 0's own additions (ADR-006 Property, ADR-029 Address), also opaque: no relation declares
  // them either. Neither table is in the fixture and neither column is set in the source data, so
  // they are nulled; both are hidden from every response by FROZEN_RESPONSE_OMIT (ADR-018) anyway.
  "Building.propertyId": null,
  "Building.addressId": null,
  "Unit.propertyId": null,
  "Unit.companyId": "Company",
  "UnitType.companyId": "Company",
};

export type FixtureReport = {
  source: { mongoUrl: string; database: string; takenAt: string };
  mongoSide: { database: string; counts: Record<string, number> };
  postgresSide: { database: string; counts: Record<string, number> };
  /** Every scalar FK set to NULL on the PostgreSQL side because its target is outside the fixture. */
  nulledForeignKeys: Array<{ model: string; field: string; targetModel: string; rows: number }>;
  /** legacy_id -> the Mongo _id it carries, per model: the comparator's id resolution, written down. */
  idMapSha256: string;
  idMapRows: number;
};

const dmmfByName = new Map<string, DmmfModel>(PostgresPrisma.dmmf.datamodel.models.map((m) => [m.name, m]));

function scalarForeignKeys(model: DmmfModel): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of model.fields) {
    if (f.kind === "object" && f.relationFromFields?.length === 1) out.set(f.relationFromFields[0], f.type);
  }
  return out;
}

export async function loadFixture(options: {
  sourceMongoUrl: string;
  sourceDb: string;
  targetMongoDb: string;
  postgresUrl: string;
}): Promise<FixtureReport> {
  const takenAt = new Date().toISOString();
  const mongo = new MongoClient(options.sourceMongoUrl);
  await mongo.connect();

  // ---- 1. the MongoDB side: an exact document copy, `_id`s preserved ------------------------
  const source = mongo.db(options.sourceDb);
  const target = mongo.db(options.targetMongoDb);
  const mongoCounts: Record<string, number> = {};
  for (const model of FIXTURE_MODELS) {
    const docs = await source.collection(model).find({}).toArray();
    await target.collection(model).deleteMany({});
    if (docs.length) await target.collection(model).insertMany(docs);
    mongoCounts[model] = await target.collection(model).countDocuments();
    if (mongoCounts[model] !== docs.length)
      throw new Error(`the Mongo side's reset did not land: ${model} copied ${docs.length} and reads back ${mongoCounts[model]}`);
  }
  await mongo.close();

  // ---- 2. the PostgreSQL side: the same rows, cuid ids, legacy_id = the Mongo _id ------------
  const mongoUrlForTarget = withDatabase(options.sourceMongoUrl, options.targetMongoDb);
  const readBack = new MongoPrismaClient({ datasourceUrl: mongoUrlForTarget });
  const pg = new PostgresPrismaClient({ datasources: { db: { url: options.postgresUrl } } }) as unknown as Record<
    string,
    { create: (a: unknown) => Promise<{ id: string }>; count: () => Promise<number> }
  > & { $executeRawUnsafe: (s: string) => Promise<number>; $disconnect: () => Promise<void> };

  // Truncate in reverse load order so children go first; CASCADE because the fixture's own rows are
  // the only rows these tables have and nothing outside the fixture may point at them.
  for (const model of [...FIXTURE_MODELS].reverse()) {
    const table = tableOf(model);
    await pg.$executeRawUnsafe(`TRUNCATE TABLE "${table}" CASCADE`);
  }

  const idMap = new Map<string, Map<string, string>>(); // model -> mongoId -> postgresId
  const nulled = new Map<string, { model: string; field: string; targetModel: string; rows: number }>();
  const pgCounts: Record<string, number> = {};

  for (const model of FIXTURE_MODELS) {
    const dmmf = dmmfByName.get(model);
    if (!dmmf) throw new Error(`the generated PostgreSQL client has no model ${model}`);
    const fks = scalarForeignKeys(dmmf);
    /*
     * Scalar and enum fields, INCLUDING LISTS. The first version of this loader excluded `isList`,
     * which silently dropped `Building.amenities` (a String[]) - 14 amenity strings across the four
     * buildings - and the comparator's first run reported every one of them as a difference. The
     * exclusion was meant to skip RELATION lists; those are `kind === "object"` and are already out.
     */
    const scalars = dmmf.fields.filter((f) => (f.kind === "scalar" || f.kind === "enum") && f.name !== "id" && f.name !== "legacyId");

    // Refuse to carry an id column across untranslated. Every `*Id` scalar is either backed by a
    // declared relation (translated through that relation's target) or named in OPAQUE_ID_COLUMNS.
    const undeclared = scalars
      .filter((f) => f.type === "String" && /Id$/.test(f.name) && !fks.has(f.name) && !(`${model}.${f.name}` in OPAQUE_ID_COLUMNS))
      .map((f) => `${model}.${f.name}`);
    if (undeclared.length)
      throw new Error(
        `these id columns are backed by no relation and are not declared in OPAQUE_ID_COLUMNS, so this ` +
          `loader will not guess what they point at: ${undeclared.join(", ")}`,
      );
    for (const [key, target] of Object.entries(OPAQUE_ID_COLUMNS)) {
      const [m, field] = key.split(".");
      if (m === model && target) fks.set(field, target);
    }

    const rows = (await (readBack as unknown as Record<string, { findMany: (a?: unknown) => Promise<Array<Record<string, unknown>>> }>)[
      lower(model)
    ].findMany()) as Array<Record<string, unknown>>;

    const map = new Map<string, string>();
    for (const row of rows) {
      const data: Record<string, unknown> = { legacyId: String(row.id) };
      for (const f of scalars) {
        if (!(f.name in row)) continue;
        let value = row[f.name];
        if (value === undefined) continue;
        const opaqueKey = `${model}.${f.name}`;
        if (opaqueKey in OPAQUE_ID_COLUMNS && OPAQUE_ID_COLUMNS[opaqueKey] === null) {
          // Declared as pointing outside the fixture: nulled by declaration, and counted only when
          // the source row actually carried a value, so the count means something.
          if (value !== null && value !== undefined) {
            const prev = nulled.get(opaqueKey);
            nulled.set(opaqueKey, { model, field: f.name, targetModel: "(declared outside the fixture)", rows: (prev?.rows ?? 0) + 1 });
          }
          data[f.name] = null;
          continue;
        }
        const targetModel = fks.get(f.name);
        if (targetModel && typeof value === "string" && value.length) {
          const resolved = idMap.get(targetModel)?.get(value);
          if (resolved) {
            value = resolved;
          } else {
            // The target row is outside the fixture. MongoDB allowed the dangling reference;
            // PostgreSQL's foreign key will not. Nulled, counted, and reported by name.
            if (f.isRequired)
              throw new Error(
                `${model}.${f.name} is REQUIRED and points at ${targetModel} ${value}, which is outside the fixture. ` +
                  `The fixture's model list cannot load ${model} without ${targetModel}.`,
              );
            value = null;
            const key = `${model}.${f.name}`;
            const prev = nulled.get(key);
            nulled.set(key, { model, field: f.name, targetModel, rows: (prev?.rows ?? 0) + 1 });
          }
        }
        data[f.name] = value;
      }
      const created = await pg[lower(model)].create({ data });
      map.set(String(row.id), created.id);
    }
    idMap.set(model, map);
    pgCounts[model] = await pg[lower(model)].count();
    if (pgCounts[model] !== rows.length)
      throw new Error(`the PostgreSQL side's reset did not land: ${model} inserted ${rows.length} and reads back ${pgCounts[model]}`);
  }

  await readBack.$disconnect();
  await pg.$disconnect();

  const flatMap = [...idMap.entries()]
    .flatMap(([model, m]) => [...m.entries()].map(([mongoId, pgId]) => `${model} ${mongoId} ${pgId}`))
    .sort();

  return {
    source: { mongoUrl: redact(options.sourceMongoUrl), database: options.sourceDb, takenAt },
    mongoSide: { database: options.targetMongoDb, counts: mongoCounts },
    postgresSide: { database: databaseOf(options.postgresUrl), counts: pgCounts },
    nulledForeignKeys: [...nulled.values()].sort((a, b) => `${a.model}.${a.field}`.localeCompare(`${b.model}.${b.field}`)),
    idMapSha256: crypto.createHash("sha256").update(flatMap.join("\n")).digest("hex"),
    idMapRows: flatMap.length,
  };
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** The real table name, taken from the generated client's own DMMF (`@@map`), never guessed. */
function tableOf(model: string): string {
  const dbName = dmmfByName.get(model)?.dbName;
  if (!dbName) throw new Error(`the generated PostgreSQL client gives no @@map table name for ${model}`);
  return dbName;
}

export function withDatabase(mongoUrl: string, database: string): string {
  const [head, query] = mongoUrl.split("?");
  const base = head.replace(/\/[^/]*$/, "");
  return `${base}/${database}${query ? `?${query}` : ""}`;
}

function databaseOf(postgresUrl: string): string {
  return (postgresUrl.split("?")[0].split("/").pop() || "(unknown)");
}

function redact(url: string): string {
  return url.replace(/(:\/\/[^:/@]+:)[^@]*@/, "$1***@");
}

if (require.main === module) {
  void (async () => {
    const report = await loadFixture({
      sourceMongoUrl: process.env.AB_SOURCE_MONGO_URL || "mongodb://127.0.0.1:27017/sukaan_b23_test",
      sourceDb: process.env.AB_SOURCE_MONGO_DB || "sukaan_b23_test",
      targetMongoDb: process.env.AB_MONGO_DB || "sukaan_ab_mongo",
      postgresUrl: process.env.AB_POSTGRES_URL || "postgresql://sukaan:sukaan@localhost:5432/sukaan_pg_ab",
    });
    console.log(JSON.stringify(report, null, 2));
  })().catch((e) => {
    console.error(`FIXTURE FAILED: ${(e as Error).message}`);
    process.exit(2);
  });
}
