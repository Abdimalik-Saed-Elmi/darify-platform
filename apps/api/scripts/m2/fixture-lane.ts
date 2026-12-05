/*
 * M2 m2-associations: THIS IS A LANE-OWNED COPY of origin/m2-core-admin-retake-0735's
 * scripts/ab-comparator/fixture.ts (the loader that lane's 34-of-34 PASS was taken with), placed in
 * scripts/m2/ so main's shared ab-comparator/fixture.ts is not touched. Its behaviour is that file's,
 * byte for byte, EXCEPT two declared additions this lane needed, both marked "m2-associations" below:
 *
 *   ANY_FIXTURE_ROW   a polymorphic id column (JournalEntry.sourceId names an Invoice, a Levy, a
 *                     LevyPayment ... by its sourceType). Translated when it names a fixture row,
 *                     carried UNCHANGED when it names a row outside the fixture, and counted.
 *   rewriteEmbedded   a column whose STRING (or Json) CONTENT embeds ids: `bookRef = "assoc:<id>"`,
 *                     `postingKey = "<company>:ASSOC_LEVY:<levy>"`, LevyRun.plannedLevies[].unitId.
 *                     The books are read BY those strings, so a verbatim copy leaves every
 *                     association's Book empty on PostgreSQL - a migration artifact, not a product
 *                     difference. Every 24-hex id inside them that names a fixture row is rewritten
 *                     to its PostgreSQL id; one that names no fixture row is left and counted.
 *
 * Both need AB_FIXTURE_DERIVED_IDS=1: the PostgreSQL id of a row not yet inserted is then known in
 * advance (derivedId), so a forward or self reference translates instead of being nulled.
 *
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
import fs from "fs";
import path from "path";
import { MongoClient } from "mongodb";
import { PrismaClient as MongoPrismaClient, Prisma as MongoPrisma } from "@prisma/client";
// M2 ticket 79: the MongoDB scalar lists that became join tables on PostgreSQL (ADR-055 / ticket 18).
import { LINK_LISTS } from "@/lib/postgres-translated-fields";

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

/*
 * THE FIXTURE, IN LOAD ORDER: a parent before anything that points at it.
 *
 * M1c's starting point is the four models below and that is still the DEFAULT, unchanged: with no
 * environment set, this list, the opaque-id declarations and the surrogate ids are exactly what
 * M1c recorded its 142 declared differences against.
 *
 * M2 (25 November 2026) extends the same loader to other groups of read routes rather than writing
 * a second one, so three things are now overridable BY ENVIRONMENT, each defaulting to M1c's
 * behaviour so that M1c's run is byte-for-byte the run it was:
 *
 *   AB_FIXTURE_MODELS       a comma-separated model list IN LOAD ORDER, replacing the four below.
 *   AB_OPAQUE_ID_COLUMNS    a JSON file merged over OPAQUE_ID_COLUMNS, so a lane declares the
 *                           opaque id columns of ITS models without editing M1c's declarations.
 *   AB_FIXTURE_DERIVED_IDS  "1" makes the surrogate id a DERIVED function of the model and the
 *                           legacy ObjectId instead of cuid(). Then two loads of one source
 *                           produce byte-identical rows, which is what lets a checksum computed
 *                           inside PostgreSQL over to_jsonb(row) prove re-runnability (M1b's
 *                           discipline) rather than only prove that two runs inserted the same
 *                           number of rows.
 */
const DEFAULT_FIXTURE_MODELS = ["Company", "Building", "UnitType", "Unit"];
export const FIXTURE_MODELS: readonly string[] = (process.env.AB_FIXTURE_MODELS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)
  .length
  ? (process.env.AB_FIXTURE_MODELS as string).split(",").map((s) => s.trim()).filter(Boolean)
  : DEFAULT_FIXTURE_MODELS;

/** The surrogate id, derived so that a re-run renders the same row. M1b's derivation, same shape. */
const DERIVED_IDS = process.env.AB_FIXTURE_DERIVED_IDS === "1";
const B36 = "0123456789abcdefghijklmnopqrstuvwxyz";
function derivedId(model: string, legacyId: string): string {
  let n = BigInt(`0x${crypto.createHash("sha256").update(`ab-fixture|${model}|${legacyId}`).digest("hex")}`);
  let out = "";
  while (out.length < 24) {
    out = B36[Number(n % 36n)] + out;
    n /= 36n;
  }
  return `c${out.slice(0, 24)}`;
}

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
const OPAQUE_ID_COLUMNS_M1C: Record<string, string | null> = {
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

/*
 * A LANE'S OWN DECLARATIONS, merged OVER M1c's and never replacing this file's. The file named by
 * AB_OPAQUE_ID_COLUMNS is read once, at load, and a lane that declares nothing changes nothing:
 * with the variable unset this is M1c's map, identical.
 */
const OPAQUE_ID_COLUMNS_EXTRA: Record<string, string | null> = process.env.AB_OPAQUE_ID_COLUMNS
  ? (JSON.parse(fs.readFileSync(process.env.AB_OPAQUE_ID_COLUMNS, "utf8")) as { columns: Record<string, string | null> }).columns
  : {};

export const OPAQUE_ID_COLUMNS: Record<string, string | null> = { ...OPAQUE_ID_COLUMNS_M1C, ...OPAQUE_ID_COLUMNS_EXTRA };

/*
 * THE THIRD ANSWER THE QUESTION NEEDED, found by M2 on `Tenant.nationalId` and `Person.nationalId`.
 *
 * The loader refuses any `*Id` String scalar that no relation backs, and the two answers it took
 * were "it points at THIS model" and `null`, "its target is outside the fixture, so null it". A
 * national identity number is neither: it ends in `Id` and it is not a reference to a row at all.
 * Declared as `null` it would have been WIPED - a real value destroyed on the PostgreSQL side and
 * then reported as a difference on every tenant - and declared as a model it would have been
 * nulled for the same reason, silently. So a column may now be declared as this sentinel, which
 * means "carry it across unchanged, it is not a reference", and the declaration is still a
 * declaration: the column is named by hand and nothing is guessed from its name.
 */
export const NOT_A_REFERENCE = "(not a reference to a row)";
/** m2-associations: a polymorphic id - any fixture row, by its own id; unchanged when outside the fixture. */
export const ANY_FIXTURE_ROW = "(any row of the fixture, by its id)";
/** m2-associations: columns whose string or Json content embeds ids (AB_OPAQUE_ID_COLUMNS' `rewriteEmbedded`). */
const REWRITE_EMBEDDED: Set<string> = new Set(
  process.env.AB_OPAQUE_ID_COLUMNS
    ? ((JSON.parse(fs.readFileSync(process.env.AB_OPAQUE_ID_COLUMNS, "utf8")) as { rewriteEmbedded?: Record<string, string> }).rewriteEmbedded
        ? Object.keys((JSON.parse(fs.readFileSync(process.env.AB_OPAQUE_ID_COLUMNS, "utf8")) as { rewriteEmbedded: Record<string, string> }).rewriteEmbedded)
        : [])
    : [],
);

/*
 * A REQUIRED PostgreSQL COLUMN THAT NO MongoDB DOCUMENT CARRIES, derived from its parent BY
 * DECLARATION (found by M2, 25 November 2026, on `LeaseTenant.companyId`).
 *
 * schema.postgres.prisma adds `companyId String @map("company_id")` to LeaseTenant - ADR-054 /
 * ticket 19, "the Company scope, denormalised so the guard is one rule over one column" - and it
 * is REQUIRED. The MongoDB document has no such field: measured over all 33 LeaseTenant documents
 * of this lane's source by scripts/m2/probe-required-columns.mjs, every one of them lacks it. So
 * there is nothing to carry and the row cannot be inserted at all; Prisma reports it as a missing
 * `lease` RELATION argument, which points at the wrong column entirely.
 *
 * It is DERIVED rather than guessed: `{ "LeaseTenant.companyId": { "viaField": "leaseId",
 * "parentModel": "Lease", "parentColumn": "companyId" } }` means "take the Company this row's Lease
 * is scoped to". The value used is the ALREADY-TRANSLATED one the parent row was inserted with, so
 * the derived column holds a PostgreSQL id and not an ObjectId, and a derivation that cannot be
 * resolved throws rather than inserting a row scoped to nothing.
 *
 * THIS IS A FINDING FOR WHOEVER LANDS THE IMPORT, not only a loader detail: every denormalised
 * company scope the translated schema adds has to be filled from somewhere, and for LeaseTenant
 * the only honest source is its Lease. A real import needs that rule written down per column.
 */
type DerivedColumn = { viaField: string; parentModel: string; parentColumn: string };
const DERIVED_COLUMNS: Record<string, DerivedColumn> = process.env.AB_OPAQUE_ID_COLUMNS
  ? ((JSON.parse(fs.readFileSync(process.env.AB_OPAQUE_ID_COLUMNS, "utf8")) as { derived?: Record<string, DerivedColumn> }).derived ?? {})
  : {};
const DERIVATION_PARENTS = new Set(Object.values(DERIVED_COLUMNS).map((d) => d.parentModel));

/*
 * m2-utility-billing: A COLUMN THE TRANSLATED SCHEMA RENAMED, read from its MongoDB name BY
 * DECLARATION. `{ "renamed": { "UtilityCompany.companyId": "parentCompanyId" } }` means "the
 * PostgreSQL column `companyId` is the MongoDB field `parentCompanyId`" (ADR-054: the 3 utility
 * models' scope column renamed; LANE-2 finding section 4). The value then goes through the
 * PostgreSQL field's own relation translation exactly as an unrenamed column does. Opt-in: a lane
 * whose declaration has no `renamed` key loads byte-for-byte as before. m2-core-manager's
 * migrate-core-manager.mjs `fieldRenames` is the same rule, unchanged.
 */
const RENAMED_COLUMNS: Record<string, string> = process.env.AB_OPAQUE_ID_COLUMNS
  ? ((JSON.parse(fs.readFileSync(process.env.AB_OPAQUE_ID_COLUMNS, "utf8")) as { renamed?: Record<string, string> }).renamed ?? {})
  : {};
const sourceNameOf = (model: string, field: string) => RENAMED_COLUMNS[`${model}.${field}`] ?? field;

/*
 * M2 m2-global-platform (ticket 49): A FOREIGN KEY THAT CLOSES A CYCLE. Company.currentMembershipId
 * points at CompanyMembership, and CompanyMembership.companyId (required) points back at Company, so
 * no load order inserts both with the reference set. A column declared under AB_OPAQUE_ID_COLUMNS'
 * `backfill` (Model.field -> target model) is inserted NULL and SET once every model of the fixture
 * is loaded, from the same legacy_id map; a target still outside the fixture then is nulled and
 * counted exactly as before. A lane that declares nothing changes nothing.
 */
const BACKFILL_COLUMNS: Record<string, string> = process.env.AB_OPAQUE_ID_COLUMNS
  ? ((JSON.parse(fs.readFileSync(process.env.AB_OPAQUE_ID_COLUMNS, "utf8")) as { backfill?: Record<string, string> }).backfill ?? {})
  : {};

export type FixtureReport = {
  source: { mongoUrl: string; database: string; takenAt: string };
  mongoSide: { database: string; counts: Record<string, number> };
  postgresSide: { database: string; counts: Record<string, number> };
  /** Every scalar FK set to NULL on the PostgreSQL side because its target is outside the fixture. */
  nulledForeignKeys: Array<{ model: string; field: string; targetModel: string; rows: number }>;
  /** m2-global-platform: cycle-closing foreign keys set after the whole fixture loaded (absent when none is declared). */
  backfilledForeignKeys?: Array<{ model: string; field: string; targetModel: string; rows: number }>;
  /** legacy_id -> the Mongo _id it carries, per model: the comparator's id resolution, written down. */
  idMapSha256: string;
  idMapRows: number;
  /** m2-associations: ids rewritten inside string/Json columns, and ids there that named no fixture row. */
  embeddedIds?: Array<{ column: string; rewritten: number; leftUnresolved: number }>;
  /** m2-associations: polymorphic id columns, translated vs carried unchanged (target outside the fixture). */
  polymorphicIds?: Array<{ column: string; translated: number; carriedUnchanged: number }>;
};

const dmmfByName = new Map<string, DmmfModel>(PostgresPrisma.dmmf.datamodel.models.map((m) => [m.name, m]));

/*
 * THE MongoDB COLLECTION A MODEL IS STORED IN, read out of the MongoDB client's own DMMF.
 *
 * The first version of this loader used the MODEL NAME as the collection name, which is true for
 * every legacy model - `Company` is stored in `Company` - and false for every Phase 0 one:
 * `Address` is stored in `core_addresses`, `ReservationLink` in `pm_reservation_links`. Taking the
 * name from the schema that owns it is the only form that is right for both, and getting it wrong
 * is invisible: a `find()` on a collection that does not exist answers zero documents rather than
 * erroring, so the fixture would have loaded an empty side and compared it happily against an
 * empty one. For M1c's four models this returns exactly the names it used before.
 */
const mongoCollectionByModel = new Map<string, string>(
  (MongoPrisma.dmmf.datamodel.models as unknown as Array<{ name: string; dbName?: string | null }>).map((m) => [m.name, m.dbName || m.name]),
);
export function mongoCollectionOf(model: string): string {
  const name = mongoCollectionByModel.get(model);
  if (!name) throw new Error(`the generated MongoDB client has no model ${model}, so its collection name cannot be read`);
  return name;
}

/*
 * THE SCALAR FOREIGN KEYS WHOSE VALUE IS AN id, AND ONLY THOSE (found by M2, 25 November 2026).
 *
 * This loader translates a foreign key by looking its value up in the id map, which is keyed by the
 * parent's MongoDB `_id`. That is only correct when the relation references the parent's `id`. Not
 * every one does: `SubscriptionPlanFeature.featureKey` references
 * `SubscriptionFeatureDefinition.featureKey`, a NATURAL KEY, and its value is the string
 * `properties_buildings`. Treated as an id it is not in the map, and because the column is REQUIRED
 * the loader stopped with "properties_buildings ... is outside the fixture" - a correct refusal to
 * guess, pointing at the wrong thing.
 *
 * So `relationToFields` is read rather than assumed: a relation that references anything other than
 * `id` carries its value across UNCHANGED, because a natural key means the same thing in both
 * databases and translating it would corrupt it. M1c's four models are unaffected - every relation
 * among Company, Building, UnitType and Unit references `id`.
 */
function scalarForeignKeys(model: DmmfModel): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of model.fields) {
    if (f.kind === "object" && f.relationFromFields?.length === 1) {
      const to = f.relationToFields ?? [];
      if (to.length === 1 && to[0] !== "id") continue;
      out.set(f.relationFromFields[0], f.type);
    }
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
    const collection = mongoCollectionOf(model);
    const docs = await source.collection(collection).find({}).toArray();
    await target.collection(collection).deleteMany({});
    if (docs.length) await target.collection(collection).insertMany(docs);
    mongoCounts[model] = await target.collection(collection).countDocuments();
    if (mongoCounts[model] !== docs.length)
      throw new Error(`the Mongo side's reset did not land: ${model} copied ${docs.length} and reads back ${mongoCounts[model]}`);
  }
  /*
   * m2-associations: EVERY fixture row's MongoDB _id -> its model, taken before anything is inserted,
   * so a polymorphic or embedded id can be told which model it names, and (with derived ids) what its
   * PostgreSQL id will be even when that row is inserted later.
   */
  const modelOfMongoId = new Map<string, string>();
  for (const model of FIXTURE_MODELS) {
    for (const d of await target.collection(mongoCollectionOf(model)).find({}, { projection: { _id: 1 } }).toArray()) modelOfMongoId.set(String(d._id), model);
  }
  if ((REWRITE_EMBEDDED.size || Object.values(OPAQUE_ID_COLUMNS).includes(ANY_FIXTURE_ROW)) && !DERIVED_IDS)
    throw new Error("polymorphic and embedded id declarations need AB_FIXTURE_DERIVED_IDS=1, so a row's PostgreSQL id is known before it is inserted");
  const embeddedCounts = new Map<string, { rewritten: number; leftUnresolved: number }>();
  const polyCounts = new Map<string, { translated: number; carriedUnchanged: number }>();
  const rewriteString = (column: string, v: string): string =>
    v.replace(/[a-f0-9]{24}/gi, (hex) => {
      const c = embeddedCounts.get(column) ?? { rewritten: 0, leftUnresolved: 0 };
      embeddedCounts.set(column, c);
      const m = modelOfMongoId.get(hex);
      if (!m) {
        c.leftUnresolved++;
        return hex;
      }
      c.rewritten++;
      return derivedId(m, hex);
    });
  const rewriteDeep = (column: string, v: unknown): unknown => {
    if (typeof v === "string") return rewriteString(column, v);
    if (Array.isArray(v)) return v.map((x) => rewriteDeep(column, x));
    if (v && typeof v === "object" && !(v instanceof Date)) return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, rewriteDeep(column, x)]));
    return v;
  };
  await mongo.close();

  // ---- 2. the PostgreSQL side: the same rows, cuid ids, legacy_id = the Mongo _id ------------
  const mongoUrlForTarget = withDatabase(options.sourceMongoUrl, options.targetMongoDb);
  const readBack = new MongoPrismaClient({ datasourceUrl: mongoUrlForTarget });
  const pg = new PostgresPrismaClient({ datasources: { db: { url: options.postgresUrl } } }) as unknown as Record<
    string,
    { create: (a: unknown) => Promise<{ id: string }>; count: () => Promise<number> }
  > & { $executeRawUnsafe: (s: string, ...values: unknown[]) => Promise<number>; $disconnect: () => Promise<void> };

  // Truncate in reverse load order so children go first; CASCADE because the fixture's own rows are
  // the only rows these tables have and nothing outside the fixture may point at them.
  for (const model of [...FIXTURE_MODELS].reverse()) {
    const table = tableOf(model);
    await pg.$executeRawUnsafe(`TRUNCATE TABLE "${table}" CASCADE`);
  }

  const idMap = new Map<string, Map<string, string>>(); // model -> mongoId -> postgresId
  // model -> postgresId -> the data it was inserted with. Kept ONLY for models a declared
  // derivation names as a parent, so nothing is held in memory that nothing reads.
  const insertedByModel = new Map<string, Map<string, Record<string, unknown>>>();
  const nulled = new Map<string, { model: string; field: string; targetModel: string; rows: number }>();
  const pendingBackfill: Array<{ model: string; field: string; targetModel: string; rowMongoId: string; targetMongoId: string }> = [];
  const backfilled = new Map<string, { model: string; field: string; targetModel: string; rows: number }>();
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
      if (m === model && target && target !== NOT_A_REFERENCE && target !== ANY_FIXTURE_ROW) fks.set(field, target);
    }

    const rows = (await (readBack as unknown as Record<string, { findMany: (a?: unknown) => Promise<Array<Record<string, unknown>>> }>)[
      lower(model)
    ].findMany()) as Array<Record<string, unknown>>;

    const map = new Map<string, string>();
    for (const row of rows) {
      const data: Record<string, unknown> = { legacyId: String(row.id) };
      for (const f of scalars) {
        const src = sourceNameOf(model, f.name);
        if (!(src in row)) continue;
        let value = row[src];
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
        // m2-associations: a polymorphic id, translated if it names a fixture row, else carried and counted.
        if (OPAQUE_ID_COLUMNS[opaqueKey] === ANY_FIXTURE_ROW) {
          if (typeof value === "string" && value.length) {
            const c = polyCounts.get(opaqueKey) ?? { translated: 0, carriedUnchanged: 0 };
            polyCounts.set(opaqueKey, c);
            const m = modelOfMongoId.get(value);
            if (m) {
              value = derivedId(m, value);
              c.translated++;
            } else c.carriedUnchanged++;
          }
          data[f.name] = value;
          continue;
        }
        // m2-associations: ids embedded in string or Json content.
        if (REWRITE_EMBEDDED.has(opaqueKey) && value !== null) {
          data[f.name] = rewriteDeep(opaqueKey, value);
          continue;
        }
        const targetModel = fks.get(f.name);
        if (targetModel && typeof value === "string" && value.length) {
          if (BACKFILL_COLUMNS[`${model}.${f.name}`] === targetModel && !idMap.get(targetModel)?.has(value)) {
            pendingBackfill.push({ model, field: f.name, targetModel, rowMongoId: String(row.id), targetMongoId: value });
            data[f.name] = null;
            continue;
          }
          // m2-associations: an OPAQUE column (no relation, so no foreign key) may name a row inserted
          // LATER - JournalEntry.reversalOfId, AssocBudgetMonth.levyRunId - whose derived id is known now.
          const opaqueForward =
            DERIVED_IDS && !scalarForeignKeys(dmmf).has(f.name) && modelOfMongoId.get(value) === targetModel ? derivedId(targetModel, value) : undefined;
          const resolved = idMap.get(targetModel)?.get(value) ?? opaqueForward;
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
      // A required column no document carries, derived from its parent by declaration.
      for (const [key, d] of Object.entries(DERIVED_COLUMNS)) {
        const [m, column] = key.split(".");
        if (m !== model) continue;
        const parentId = data[d.viaField];
        const parentData = typeof parentId === "string" ? insertedByModel.get(d.parentModel)?.get(parentId) : undefined;
        const value = parentData?.[d.parentColumn];
        if (value === undefined || value === null)
          throw new Error(
            `${key} is declared as derived from ${d.parentModel}.${d.parentColumn} through ${model}.${d.viaField}, ` +
              `and it cannot be resolved for the row whose legacy_id is ${String(data.legacyId)} ` +
              `(${d.viaField}=${String(parentId)}). A row scoped to nothing is not inserted.`,
          );
        data[column] = value;
      }
      if (DERIVED_IDS) data.id = derivedId(model, String(row.id));
      const created = await pg[lower(model)].create({ data });
      if (DERIVATION_PARENTS.has(model)) {
        if (!insertedByModel.has(model)) insertedByModel.set(model, new Map());
        insertedByModel.get(model)!.set(created.id, data);
      }
      map.set(String(row.id), created.id);
    }
    idMap.set(model, map);
    pgCounts[model] = await pg[lower(model)].count();
    if (pgCounts[model] !== rows.length)
      throw new Error(`the PostgreSQL side's reset did not land: ${model} inserted ${rows.length} and reads back ${pgCounts[model]}`);
  }

  for (const b of pendingBackfill) {
    const key = `${b.model}.${b.field}`;
    const target = idMap.get(b.targetModel)?.get(b.targetMongoId);
    const rowId = idMap.get(b.model)?.get(b.rowMongoId);
    if (!rowId) throw new Error(`backfill ${key}: the row ${b.rowMongoId} was not inserted`);
    if (!target) {
      const prev = nulled.get(key);
      nulled.set(key, { model: b.model, field: b.field, targetModel: b.targetModel, rows: (prev?.rows ?? 0) + 1 });
      continue;
    }
    // Raw, one column: a client update() would also stamp @updatedAt with the load's wall clock, and
    // the row would then differ between two loads (and from the source).
    const col = (dmmfByName.get(b.model)?.fields.find((f) => f.name === b.field) as { dbName?: string | null } | undefined)?.dbName || b.field;
    const n = await pg.$executeRawUnsafe(`UPDATE "${tableOf(b.model)}" SET "${col}" = $1 WHERE id = $2`, target, rowId);
    if (n !== 1) throw new Error(`backfill ${key}: UPDATE touched ${n} row(s), expected 1`);
    const prev = backfilled.get(key);
    backfilled.set(key, { model: b.model, field: b.field, targetModel: b.targetModel, rows: (prev?.rows ?? 0) + 1 });
  }

  /*
   * ---- M2 TICKET 79: THE MongoDB SCALAR LISTS THAT BECAME JOIN TABLES, WHICH THIS LOADER DROPPED --
   *
   * ADR-055 / ticket 18 replaced three MongoDB `String[] @db.ObjectId` arrays with join tables
   * (lib/postgres-translated-fields.ts `LINK_LISTS`): `User.utilityCompanyIds` ->
   * user_utility_company, `UtilityCompany.assignedBuildingIds` -> utility_company_building,
   * `PromoCode.companyIds` -> promo_code_company.
   *
   * THE GAP: the insert loop above takes its field list from the POSTGRESQL DMMF's scalars, and on
   * PostgreSQL those three fields DO NOT EXIST - they are relations now. So every value a source
   * document held in one of them was silently dropped, and nothing noticed, because NO FIXTURE HAD
   * EVER HELD A ROW THAT USED ONE. The m2-utility-billing opaque-ids note records the measurement
   * that made it invisible: "0 Users carry utilityCompanyId or a non-empty utilityCompanyIds, all 3
   * UtilityCompany rows have an empty assignedBuildingIds, so the join tables user_utility_company
   * and utility_company_building are EMPTY on both sides by construction, not by omission". True -
   * and it hid a loader that could not have carried them if they had not been empty.
   *
   * MEASURED, not inferred (ticket 79's lane run 1, docs/docs/findings/M2-ticket79-utility-dashboard-1205/):
   * with a planted UTILITY_ADMIN whose `utilityCompanyIds` holds one id, three admin routes reported
   * `utilityCompanyIds` as length 1 on MongoDB and length 0 on PostgreSQL, and the join table read 0
   * rows straight after the load and before any request. The application's own translation extension
   * is NOT at fault and was measured separately: given the join row, it returns the array, resolves
   * `{ has: id }` and feeds `resolveAssignedCompanyIds` correctly
   * (scripts/m2/measure-utility-company-ids-link-list.ts).
   *
   * THE JOIN MODEL, ITS TWO COLUMNS AND THE FAR MODEL ARE READ OUT OF THE DMMF, never spelled here:
   * the relation named by LINK_LISTS gives the join model, the join model's relation BACK to the
   * owner gives the owner column, and `key` gives the far column, whose own relation gives the model
   * to translate each element through.
   *
   * ORDER IS NOT CARRIED, and that is the schema's own decision, not a shortcut: the join rows have
   * a composite primary key and no ordinal column (schema.postgres.prisma `UserUtilityCompany`,
   * `UtilityCompanyBuilding`, `PromoCodeCompany`), because - as PromoCodeCompany's own doc comment
   * records - the arrays were read and written as SETS, so order was never observable.
   *
   * IDEMPOTENT: the join rows are `onDelete: Cascade` children of the owning table, which this
   * loader TRUNCATEs CASCADE before every load, so a second load starts from zero of them too. The
   * count is read back from the database, like every other count here.
   */
  const linkRows = new Map<string, { model: string; field: string; joinModel: string; farModel: string; rows: number; elementsOutsideTheFixture: number }>();
  for (const model of FIXTURE_MODELS) {
    const lists = LINK_LISTS[model];
    if (!lists) continue;
    const ownerDmmf = dmmfByName.get(model);
    if (!ownerDmmf) throw new Error(`the generated PostgreSQL client has no model ${model}`);
    for (const [mongoField, link] of Object.entries(lists)) {
      const key = `${model}.${mongoField}`;
      const rel = ownerDmmf.fields.find((f) => f.name === link.relation && f.kind === "object");
      if (!rel) throw new Error(`${key}: LINK_LISTS names the relation ${link.relation}, which ${model} does not have on PostgreSQL`);
      const joinModel = rel.type;
      const joinDmmf = dmmfByName.get(joinModel);
      if (!joinDmmf) throw new Error(`${key}: the generated PostgreSQL client has no join model ${joinModel}`);
      const backRel = joinDmmf.fields.find((f) => f.kind === "object" && f.type === model);
      const ownerColumn = backRel?.relationFromFields?.[0];
      if (!ownerColumn) throw new Error(`${key}: ${joinModel} has no relation back to ${model}, so the owning column cannot be read from the DMMF`);
      const farRel = joinDmmf.fields.find((f) => f.kind === "object" && f.relationFromFields?.[0] === link.key);
      if (!farRel) throw new Error(`${key}: ${joinModel} has no relation whose foreign key is ${link.key}`);
      const farModel = farRel.type;
      /*
       * The SOURCE documents are re-read here rather than kept from the insert loop: the array is a
       * MongoDB-only field and the insert loop has no reason to hold it, and re-reading keeps this
       * pass's figures a read of the database rather than of a variable.
       */
      const sourceRows = (await (readBack as unknown as Record<string, { findMany: (a?: unknown) => Promise<Array<Record<string, unknown>>> }>)[
        lower(model)
      ].findMany()) as Array<Record<string, unknown>>;
      const data: Array<Record<string, string>> = [];
      let outside = 0;
      for (const row of sourceRows) {
        const ownerPgId = idMap.get(model)?.get(String(row.id));
        if (!ownerPgId) throw new Error(`${key}: the ${model} row ${String(row.id)} was not inserted`);
        const raw = row[mongoField];
        if (!Array.isArray(raw)) continue;
        // A SET, per the schema's own note: a repeated element would otherwise collide with the
        // composite primary key, and MongoDB's array does not forbid one.
        for (const element of new Set(raw.map((v) => String(v)).filter((v) => v.length))) {
          const farPgId = idMap.get(farModel)?.get(element);
          if (!farPgId) {
            // The target row is outside the fixture. MongoDB allowed the dangling id; a join row
            // cannot be null, so it is skipped and COUNTED by name, like a nulled foreign key.
            outside++;
            continue;
          }
          data.push({ [ownerColumn]: ownerPgId, [link.key]: farPgId });
        }
      }
      if (data.length) {
        await (pg as unknown as Record<string, { createMany: (a: unknown) => Promise<{ count: number }> }>)[lower(joinModel)].createMany({ data });
      }
      const readBackCount = await (pg as unknown as Record<string, { count: () => Promise<number> }>)[lower(joinModel)].count();
      if (readBackCount !== data.length)
        throw new Error(
          `${key}: ${data.length} join row(s) were written to ${tableOf(joinModel)} and it reads back ${readBackCount}; ` +
            "the link-list load did not land",
        );
      linkRows.set(key, { model, field: mongoField, joinModel, farModel, rows: data.length, elementsOutsideTheFixture: outside });
    }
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
    ...(backfilled.size ? { backfilledForeignKeys: [...backfilled.values()].sort((a, b) => `${a.model}.${a.field}`.localeCompare(`${b.model}.${b.field}`)) } : {}),
    // M2 ticket 79: the scalar lists that became join tables, per Model.field, read back from the database.
    linkLists: [...linkRows.values()].sort((a, b) => `${a.model}.${a.field}`.localeCompare(`${b.model}.${b.field}`)),
    idMapSha256: crypto.createHash("sha256").update(flatMap.join("\n")).digest("hex"),
    idMapRows: flatMap.length,
    embeddedIds: [...embeddedCounts.entries()].map(([column, c]) => ({ column, ...c })).sort((a, b) => a.column.localeCompare(b.column)),
    polymorphicIds: [...polyCounts.entries()].map(([column, c]) => ({ column, ...c })).sort((a, b) => a.column.localeCompare(b.column)),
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
