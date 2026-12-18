/*
 * P2-02 (issue #100) - THE WRITE COMPARATOR: the same write sent to Express-on-MongoDB and to
 * Express-on-PostgreSQL, both built from the same fixture, judged on the RESPONSE and on the
 * RESULTING DATABASE STATE.
 *
 *   ts-node -r tsconfig-paths/register --transpile-only scripts/p2/write-comparator/run.ts
 *     --route="POST /api/v1/admin/facilities" --report=<report.json> [--plant=<name>] [--scenarios=<probe>]
 *
 * The two arms are serve-arm.ts (the production chain: createLegacyExpressApp behind the NestJS
 * gateway), running one per database before this starts; run-lane.sh is the from-nothing driver that
 * builds both, restarts them before every run, and runs this. Environment:
 *   P2_MONGO_BASE / P2_PG_BASE   the two arms' base URLs
 *   P2_MONGO_URL                 the MongoDB arm's database, e.g. mongodb://127.0.0.1:27811/p202_mongo?replicaSet=p202
 *   P2_PG_URL                    the PostgreSQL arm's database (its name must start with P2_PG_DB_PREFIX, default p202_)
 *   JWT_SECRET_KEY               the arms' secret: tokens are minted here, per arm, for each actor
 *
 * WHAT IS PINNED IN CODE (bindings.ts): per route, its scenario file, the inventory its declared model
 * set is read from (P2-01's inventory.json), the cover tags it must reach - derived from the guard
 * chain's own source and the route's zod schema - the stated exclusions, and the auxiliary requests a
 * scenario may make. A scenario file that declares any of these is refused.
 *
 * A SCENARIO IS DATA (scenarios-*.json): its requests (actor, token kind, method, path, body, headers,
 * expected status / code / reason), the tags it claims, optional setup edits applied identically to
 * both arms before it and reverted (and the revert proven) after it, and optionally a declared fault
 * (arm-hooks.ts). A claimed tag counts only when both arms answered as the tag demands (tagMet).
 * #134: a request's path is the route's TEMPLATE; each `:param` is declared in its `params` as the row it
 * means ({ model, where }, path-params.ts) and looked up on each arm, so each arm is sent its own id.
 * #141: a request may carry `multipart` parts (text fields and committed files under fixtures/,
 * multipart.ts) instead of a JSON `body`; the body is built ONCE and both arms are sent the same bytes -
 * same boundary, same part order. Every response body and every row read passes through
 * large-fields.ts first: a data URL (an embedded picture, owner ruling of 6 Dec, #122) or any string of
 * 64 KiB or more is compared and reported as its fingerprint (bytes, sha256), never as its bytes.
 *
 * PER SCENARIO, ON EACH ARM: a snapshot of EVERY table / collection (a sha256 per row computed INSIDE
 * PostgreSQL over to_jsonb(row); a sha256 per document of canonical EJSON on MongoDB), first compared
 * with the snapshot the previous scenario ended on (R8), then the requests, a settled second snapshot
 * and the delta between them. The declared models' changed rows are fetched in full and translated to
 * Prisma field-name space; judge.ts compares them, the responses and their headers under rules R1-R7.
 * After the last scenario a quiet period, and a last snapshot that must equal the one before it.
 *
 * THE VERDICT IS THE EXIT CODE AND THE REPORT'S `verdict` FIELD, written together:
 *   0 PASS   every scenario identical under the rules, and the scenario set covers what it must
 *   1 FAIL   a difference, a scope breach, a 5xx, or a coverage gap - each named in the report
 *   2 CANNOT ANSWER  the arms, databases or fixture are not what this needs (no verdict is implied)
 *   3 PLANT DID NOT LAND  --plant was given and the hook never acted: the run proves nothing
 * The report carries no wall-clock value and no raw id, so two clean runs on two fresh loads are
 * byte-identical (run-lane.sh asserts it with cmp).
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { MongoClient, BSON, ObjectId, type Db } from "mongodb";
import { Prisma as MongoPrisma } from "@prisma/client";
import {
  ARMS,
  DB_CLOCK_TOLERANCE_MS,
  HEADERS_NOT_COMPARED,
  fixtureName,
  judgeScenario,
  nameNewRows,
  type ArmDelta,
  type ArmName,
  type ArmObservation,
  type ArmResponse,
  type Difference,
  type IdNames,
  type ModelShape,
  type Row,
  type ScenarioJudgement,
} from "./judge";
import { HOOK_HEADERS, PLANTS } from "./arm-hooks";
import { BINDINGS, INVENTORY, requiredCovers } from "./bindings";
import { fillPath, isRowRef, paramProblems, rowCountRefusal, type PathParams, type RowRef } from "./path-params";
import { FIXTURES_DIR, boundaryFor, encodeMultipart, flipLastByteOfFirstFile, multipartContentType, multipartProblems, type MultipartPart, type ResolvedPart } from "./multipart";
import { LARGE_FIELD_RULE, fingerprintLarge } from "./large-fields";
import { LINK_LISTS } from "../../../src/lib/postgres-translated-fields";

const API_ROOT = path.resolve(__dirname, "..", "..", "..");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const PG = require(path.join(API_ROOT, "node_modules", ".prisma", "client-postgres")) as {
  PrismaClient: new (o: unknown) => PgClient;
  Prisma: { dmmf: { datamodel: { models: DmmfModel[] } } };
};
type PgClient = {
  $queryRawUnsafe: <T = unknown>(sql: string, ...v: unknown[]) => Promise<T>;
  $executeRawUnsafe: (sql: string, ...v: unknown[]) => Promise<number>;
  $disconnect: () => Promise<void>;
};
type DmmfField = { name: string; dbName?: string | null; kind: string; type: string; isList: boolean; isUpdatedAt?: boolean; default?: unknown; relationFromFields?: string[] };
type DmmfModel = { name: string; dbName?: string | null; fields: DmmfField[]; uniqueIndexes?: Array<{ fields: string[] }>; uniqueFields?: string[][] };

// ---- arguments and refusal ---------------------------------------------------------------------------
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const ROUTE = arg("route");
const REPORT = arg("report");
const PLANT = arg("plant") ?? null;
/*
 * #134: a plant THIS runner makes, not an arm hook. param-mongo-id-on-both sends the MongoDB arm's id for
 * every :param to BOTH arms - exactly what sending a path literally did before #134 - so a run of it
 * proves the per-arm resolution is what makes a :param route comparable. It lands only on a request with
 * a :param; anywhere else the run answers PLANT DID NOT LAND.
 */
/*
 * #141: upload-byte-flipped sends the PostgreSQL arm the request's multipart body with ONE byte of its first
 * file part changed (multipart.ts flipLastByteOfFirstFile), same boundary, same length; the MongoDB arm gets
 * the scenario's own bytes. It lands only on a request with a file part.
 */
/*
 * #204 (R10): two plants on a link list, each ONE join row written straight into the PostgreSQL arm's join table
 * after a scenario's requests and before its snapshot, MongoDB untouched:
 *   link-extra-on-postgres   one more far row linked to a row of the owner model the scenario INSERTED - the
 *                            list differs by one id, so the row must differ (a planted extra company on one arm).
 *   link-only-on-postgres    one far row linked to an owner row the scenario did NOT write - nothing in the owner
 *                            table moves, only the join table, so the fold must surface it as the owner modified on
 *                            one arm only.
 * Each lands once, on the first scenario that offers such an owner row (of a declared model with a link list).
 */
const RUNNER_PLANTS = ["param-mongo-id-on-both", "upload-byte-flipped", "link-extra-on-postgres", "link-only-on-postgres"];
const ALL_PLANTS = [...PLANTS, "5xx-both", ...RUNNER_PLANTS];

function cannot(why: string): never {
  process.stderr.write(`p2-write-comparator: CANNOT ANSWER - ${why}\n`);
  if (REPORT) fs.writeFileSync(REPORT, JSON.stringify({ verdict: "CANNOT ANSWER", reason: why }, null, 2) + "\n", "utf8");
  process.exit(2);
}
if (!ROUTE || !REPORT) cannot("usage: run.ts --route=<METHOD path, a key of bindings.ts> --report=<file> [--plant=<name>] [--scenarios=<probe file>]");
const BINDING = BINDINGS[ROUTE] ?? cannot(`no binding for ${ROUTE} in bindings.ts`);
// --scenarios replaces the binding's file for a PROBE (a finding, not the gate); the coverage rules are the binding's either way.
const SCENARIOS = path.resolve(API_ROOT, arg("scenarios") ?? BINDING.scenarios);
let COVERS: ReturnType<typeof requiredCovers>;
try { COVERS = requiredCovers(BINDING); } catch (e) { cannot(`the required cover tags could not be derived: ${(e as Error).message}`); }
if (PLANT && !ALL_PLANTS.includes(PLANT)) cannot(`unknown plant ${PLANT}; known: ${ALL_PLANTS.join(", ")}`);

const env = (k: string) => process.env[k] || cannot(`${k} is not set`);
const MONGO_BASE = env("P2_MONGO_BASE");
const PG_BASE = env("P2_PG_BASE");
const MONGO_URL = env("P2_MONGO_URL");
const PG_URL = env("P2_PG_URL");
const SECRET = env("JWT_SECRET_KEY");
const PG_PREFIX = process.env.P2_PG_DB_PREFIX || "p202_";
if (/:27017\b/.test(MONGO_URL)) cannot("27017 holds the shared fixture; the comparator never writes it");
const MONGO_DB = new URL(MONGO_URL.replace(/^mongodb:/, "http:")).pathname.replace(/^\//, "");
const PG_DB = new URL(PG_URL.replace(/^postgres(ql)?:/, "http:")).pathname.replace(/^\//, "");
if (!MONGO_DB) cannot("P2_MONGO_URL names no database");
if (!PG_DB.startsWith(PG_PREFIX)) cannot(`the PostgreSQL arm's database ${PG_DB} does not start with ${PG_PREFIX}`);

// ---- the scenario file ---------------------------------------------------------------------------------
type Edit = { model: string; where: Record<string, unknown>; set: Record<string, unknown> };
type RequestSpec = {
  actor: string | null;
  /** valid (default); bad-signature: signed with another secret; expired: exp before the arms' frozen clock. */
  token?: "valid" | "bad-signature" | "expired";
  method: string;
  /** The route's own template (e.g. /api/v1/admin/facilities/:facilityId); never an arm's id. */
  path: string;
  /** #134: per :param, the row it means, looked up on each arm by natural key (path-params.ts). */
  params?: PathParams;
  body?: unknown;
  /** #141: a multipart/form-data body instead of `body`: its parts in the order sent (multipart.ts). */
  multipart?: MultipartPart[];
  /** Extra request headers (e.g. Origin, so the CORS headers are compared). */
  headers?: Record<string, string>;
  expect: { status: number; code?: string; reason?: string };
};
type Scenario = { name: string; covers: string[]; why?: string; setup?: Edit[]; fault?: string; requests: RequestSpec[] };
type ScenarioFile = {
  lane: string;
  route: string;
  actors: Record<string, { email: string }>;
  naturalKeys: Record<string, string[]>;
  scenarios: Scenario[];
};
// Line endings normalised before hashing, so a CRLF checkout reproduces the report byte for byte.
const scenarioText = fs.readFileSync(SCENARIOS, "utf8").replace(/\r\n/g, "\n");
const file = JSON.parse(scenarioText) as ScenarioFile;
if (file.route !== BINDING.route) cannot(`${SCENARIOS} is for ${file.route}, not ${BINDING.route}`);
for (const k of ["inventory", "requiredCovers", "notApplicable"]) {
  if (k in (file as unknown as Record<string, unknown>)) cannot(`${SCENARIOS} declares "${k}"; coverage, the inventory and exclusions are pinned in bindings.ts, never by a scenario file`);
}
const names = new Set<string>();
for (const s of file.scenarios) {
  if (names.has(s.name)) cannot(`scenario name ${s.name} is used twice`);
  names.add(s.name);
}

// The declared model set: P2-01's pinned inventory, observed models plus conditional ones.
const inventoryPath = path.resolve(API_ROOT, INVENTORY);
const inventory = JSON.parse(fs.readFileSync(inventoryPath, "utf8")) as { writes?: unknown[]; registrations?: unknown[] } & Record<string, unknown>;
// #108: P2-01's inventory writes a conditional set as an object ({ models, when, metByThisRequest }) on the unit
// creates; until then every entry was a model name. Both forms are read as the model names they declare.
type InvEntry = { key: string; observed?: { models: string[]; whyNoSuccess?: string }; conditionalModels?: Array<string | { models: string[] }> };
const invEntries = (Object.values(inventory).find((v) => Array.isArray(v) && (v as InvEntry[]).some((e) => e && (e as InvEntry).key === file.route)) ?? []) as InvEntry[];
const invEntry = invEntries.find((e) => e.key === file.route) ?? cannot(`${file.route} is not in ${INVENTORY}`);
const DECLARED = [...new Set([...(invEntry.observed?.models ?? []), ...(invEntry.conditionalModels ?? []).flatMap((c) => (typeof c === "string" ? [c] : c.models))])].sort();
// #222: a route that refuses by design (DELETE an Invoice) was OBSERVED to write nothing: its empty set is declared, and R5 fails any change.
if (!DECLARED.length && !invEntry.observed?.whyNoSuccess) cannot(`${file.route} has no observed model set in ${INVENTORY}`);
for (const m of DECLARED) if (!file.naturalKeys[m]) cannot(`declared model ${m} has no natural key in ${SCENARIOS}`);
for (const s of file.scenarios) {
  for (const r of s.requests) {
    const key = `${r.method} ${r.path}`;
    if (key !== BINDING.route && !BINDING.auxiliary[key]) cannot(`scenario ${s.name} sends ${key}: neither ${BINDING.route} nor an auxiliary request bindings.ts allows`);
    let problems: string[];
    try { problems = paramProblems(r.path, r.params); } catch (e) { problems = [(e as Error).message]; }
    if (problems.length) cannot(`scenario ${s.name} sends ${key}: ${problems.join("; ")}`);
    if (r.multipart !== undefined) {
      if (r.body !== undefined) cannot(`scenario ${s.name} sends ${key} with both a body and multipart parts`);
      const mp = multipartProblems(r.multipart);
      if (mp.length) cannot(`scenario ${s.name} sends ${key}: ${mp.join("; ")}`);
    }
  }
  if (`${s.requests[s.requests.length - 1]?.method} ${s.requests[s.requests.length - 1]?.path}` !== BINDING.route) cannot(`scenario ${s.name} must end with a request to ${BINDING.route}`);
}
// #141: every fixture file a multipart part names, read ONCE: both arms are sent these bytes, and the report
// carries each one's fingerprint, so a changed fixture is a changed report.
const FIXTURE_ROOT = path.join(__dirname, FIXTURES_DIR);
const fixtureBytes = new Map<string, Buffer>();
for (const s of file.scenarios) {
  for (const r of s.requests) {
    for (const p of r.multipart ?? []) {
      if (!("file" in p) || fixtureBytes.has(p.file)) continue;
      const at = path.join(FIXTURE_ROOT, p.file);
      if (path.dirname(at) !== FIXTURE_ROOT || !fs.existsSync(at) || !fs.statSync(at).isFile()) cannot(`scenario ${s.name}: ${p.file} is not a file in ${path.relative(API_ROOT, FIXTURE_ROOT)}`);
      fixtureBytes.set(p.file, fs.readFileSync(at));
    }
  }
}
const resolvedParts = (parts: MultipartPart[]): ResolvedPart[] =>
  parts.map((p) => ("file" in p ? { name: p.name, value: fixtureBytes.get(p.file)!, filename: p.filename ?? p.file, contentType: p.contentType } : { name: p.name, value: Buffer.from(p.value, "utf8") }));
const FIXTURE_FILES = Object.fromEntries(
  [...fixtureBytes.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([f, b]) => [`${path.relative(API_ROOT, FIXTURE_ROOT).split(path.sep).join("/")}/${f}`, { bytes: b.length, sha256: crypto.createHash("sha256").update(b).digest("hex") }]),
);

// The legacy app's rate limiter admits 100 requests per IP per window; the arms are restarted per run.
const REQUESTS_PER_ARM = file.scenarios.reduce((n, s) => n + s.requests.length, 0);
if (REQUESTS_PER_ARM > 90) cannot(`${REQUESTS_PER_ARM} requests per arm would run into the legacy app's rate limiter (100 per window)`);

// ---- the two clients' shapes -----------------------------------------------------------------------------
const mongoModels = MongoPrisma.dmmf.datamodel.models as unknown as DmmfModel[];
const pgModels = PG.Prisma.dmmf.datamodel.models;
const scalars = (m: DmmfModel) => m.fields.filter((f) => f.kind === "scalar" || f.kind === "enum");
const isClock = (f: DmmfField) => Boolean(f.isUpdatedAt) || (typeof f.default === "object" && f.default !== null && (f.default as { name?: string }).name === "now");
const SHAPES: Record<string, ModelShape> = {};
for (const mm of mongoModels) {
  const pm = pgModels.find((x) => x.name === mm.name);
  if (!pm) continue;
  const mf = scalars(mm);
  const pf = scalars(pm);
  const clockM = mf.filter(isClock).map((f) => f.name).sort();
  const clockP = pf.filter(isClock).map((f) => f.name).sort();
  if (DECLARED.includes(mm.name) && clockM.join() !== clockP.join()) {
    cannot(`${mm.name}: the two clients disagree on which columns the database side produces (${clockM} vs ${clockP})`);
  }
  SHAPES[mm.name] = {
    name: mm.name,
    fields: { mongo: mf.map((f) => f.name), postgres: pf.map((f) => f.name) },
    clockFields: clockM,
    translationAdded: pf.map((f) => f.name).filter((n) => !mf.some((f) => f.name === n)).sort(),
  };
}
// R6: the PostgreSQL-only columns left out of the comparison are the committed register's, exactly.
const REGISTER = (JSON.parse(fs.readFileSync(path.join(__dirname, "translation-added.json"), "utf8")) as { models: Record<string, Record<string, string>> }).models;
for (const m of DECLARED) {
  const derived = SHAPES[m]?.translationAdded ?? [];
  const registered = Object.keys(REGISTER[m] ?? {}).sort();
  if (derived.join() !== registered.join()) {
    cannot(`${m}: the PostgreSQL-only columns are [${derived.join(", ")}] and translation-added.json registers [${registered.join(", ")}]; every one must be compared or registered with its reason`);
  }
  SHAPES[m].translationAdded = registered;
}
for (const m of DECLARED) if (!SHAPES[m]) cannot(`declared model ${m} is not a model of both clients`);
/*
 * R10 LINK LISTS (#204): a MongoDB scalar list that PostgreSQL keeps as a join table (ADR-055 ticket 18) - the
 * translation seam's own map, LINK_LISTS in src/lib/postgres-translated-fields.ts - is compared AS THE LIST. On
 * PostgreSQL each owner row carries its join rows' far keys under the MongoDB field's name, and they are part of the
 * row's hash, so a write to the join table alone is the owner row modified (and R5 catches it when the owner is not
 * declared); the join table is not a model of its own. On MongoDB the array is de-duplicated (the seam reads a set).
 * The judge compares the two lists in id-name order, so neither arm's raw id order counts.
 */
type LinkTable = { table: string; owner: string; field: string; ownerCol: string; keyCol: string; farTable: string };
const LINK_TABLES: LinkTable[] = Object.entries(LINK_LISTS).flatMap(([owner, lists]) =>
  Object.entries(lists).flatMap(([field, l]) => {
    const om = pgModels.find((x) => x.name === owner);
    if (!om) return [];
    const rel = om.fields.find((f) => f.name === l.relation) ?? cannot(`LINK_LISTS ${owner}.${field}: the PostgreSQL client has no relation ${l.relation}`);
    const jm = pgModels.find((x) => x.name === rel.type) ?? cannot(`LINK_LISTS ${owner}.${field}: no join model ${rel.type}`);
    const back = jm.fields.find((f) => f.kind === "object" && f.type === owner && (f.relationFromFields?.length ?? 0) === 1) ?? cannot(`LINK_LISTS ${owner}.${field}: ${jm.name} has no single-column relation back to ${owner}`);
    const col = (n: string) => {
      const f = jm.fields.find((x) => x.name === n) ?? cannot(`LINK_LISTS ${owner}.${field}: ${jm.name} has no field ${n}`);
      return f.dbName || f.name;
    };
    const far = jm.fields.find((f) => f.kind === "object" && f.relationFromFields?.[0] === l.key) ?? cannot(`LINK_LISTS ${owner}.${field}: ${jm.name} has no relation through ${l.key}`);
    const fm = pgModels.find((x) => x.name === far.type) ?? cannot(`LINK_LISTS ${owner}.${field}: no model ${far.type}`);
    return [{ table: jm.dbName || jm.name, owner, field, ownerCol: col(back.relationFromFields![0]), keyCol: col(l.key), farTable: fm.dbName || fm.name }];
  }),
);
const LINK_TABLE_NAMES = new Set(LINK_TABLES.map((l) => l.table));
for (const l of LINK_TABLES) if (SHAPES[l.owner]) SHAPES[l.owner].linkLists = [...(SHAPES[l.owner].linkLists ?? []), l.field].sort();
const collectionModel = new Map(mongoModels.map((m) => [m.dbName || m.name, m]));
const tableModel = new Map(pgModels.map((m) => [m.dbName || m.name, m]));
const declaredCollections = new Map(DECLARED.map((m) => [mongoModels.find((x) => x.name === m)!.dbName || m, m]));
const declaredTables = new Map(DECLARED.map((m) => [pgModels.find((x) => x.name === m)!.dbName || m, m]));

// ---- translation to Prisma field-name space ----------------------------------------------------------
const plain = (v: unknown): unknown => {
  if (v instanceof ObjectId) return v.toHexString();
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") {
    const bsonType = (v as { _bsontype?: string })._bsontype;
    if (bsonType) return BSON.EJSON.serialize(v as never, { relaxed: true });
    return Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, plain(x)]));
  }
  return v;
};
function mongoRow(model: DmmfModel, doc: Record<string, unknown>): Row {
  const row: Row = {};
  const seen = new Set<string>();
  for (const f of scalars(model)) {
    const key = f.dbName || f.name;
    seen.add(key);
    if (key in doc) row[f.name] = plain(doc[key]);
  }
  // A key the client does not name is kept under its own name, so it is compared and never dropped.
  for (const k of Object.keys(doc)) if (!seen.has(k)) row[k] = plain(doc[k]);
  // R10: a link list is a set (the seam reads distinct join rows); its order is the judge's (id-name order).
  for (const field of Object.keys(LINK_LISTS[model.name] ?? {})) if (Array.isArray(row[field])) row[field] = [...new Set(row[field] as unknown[])];
  return fingerprintLarge(row) as Row;
}
const pgInstant = (v: unknown) => (typeof v === "string" ? new Date(/(Z|[+-]\d\d:?\d\d)$/.test(v) ? v : `${v}Z`).toISOString() : v);
function pgRow(model: DmmfModel, json: Record<string, unknown>): Row {
  const row: Row = {};
  const seen = new Set<string>();
  for (const f of scalars(model)) {
    const col = f.dbName || f.name;
    seen.add(col);
    if (!(col in json)) continue;
    const v = json[col];
    row[f.name] = f.type === "DateTime" && v !== null ? (f.isList ? (v as unknown[]).map(pgInstant) : pgInstant(v)) : v;
  }
  for (const k of Object.keys(json)) if (!seen.has(k)) row[k] = json[k];
  return fingerprintLarge(row) as Row;
}

// ---- snapshots -------------------------------------------------------------------------------------------
type Snap = Map<string, Map<string, { sha: string; row?: Row }>>; // model (or ?table) -> rowKey -> sha (+ row for declared)
const canonEjson = (v: unknown) => BSON.EJSON.stringify(v as never, { relaxed: false });

async function mongoSnapshot(db: Db): Promise<Snap> {
  const snap: Snap = new Map();
  const colls = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).filter((n) => !n.startsWith("system.")).sort();
  for (const name of colls) {
    const model = collectionModel.get(name);
    const key = model ? model.name : `?${name}`;
    const rows = new Map<string, { sha: string; row?: Row }>();
    // Every document's row is kept (the fixture is small): R2 needs it to tell a real change from an
    // absent field becoming an explicit null, which changes MongoDB's document hash and nothing else.
    for (const d of await db.collection(name).find({}).toArray()) {
      const id = d._id instanceof ObjectId ? d._id.toHexString() : canonEjson(d._id);
      rows.set(id, { sha: crypto.createHash("sha256").update(canonEjson(d)).digest("hex"), row: model ? mongoRow(model, d as Record<string, unknown>) : (fingerprintLarge(plain(d)) as Row) });
    }
    snap.set(key, rows);
  }
  return snap;
}

let pgTables: Array<{ table: string; hasId: boolean; hasLegacy: boolean }> = [];
async function pgSnapshot(pg: PgClient): Promise<Snap> {
  const snap: Snap = new Map();
  // R10: a join table of LINK_LISTS is not a model of its own; its rows are folded into their owners below.
  const parts = pgTables.filter((t) => !LINK_TABLE_NAMES.has(t.table)).map(
    (t) =>
      `SELECT ${sqlLit(t.table)} AS t, ${t.hasId ? `x."id"::text` : `NULL::text`} AS k, ` +
      `encode(sha256(convert_to(to_jsonb(x)::text, 'UTF8')), 'hex') AS h FROM "${t.table}" x`,
  );
  const rows = parts.length ? await pg.$queryRawUnsafe<Array<{ t: string; k: string | null; h: string }>>(parts.join(" UNION ALL ")) : [];
  for (const t of pgTables) {
    if (LINK_TABLE_NAMES.has(t.table)) continue;
    const model = tableModel.get(t.table);
    snap.set(model ? model.name : `?${t.table}`, new Map());
  }
  for (const r of rows) {
    const model = tableModel.get(r.t);
    snap.get(model ? model.name : `?${r.t}`)!.set(r.k ?? r.h, { sha: r.h });
  }
  for (const [table, modelName] of declaredTables) {
    const model = tableModel.get(table)!;
    const full = await pg.$queryRawUnsafe<Array<{ j: Record<string, unknown> }>>(`SELECT to_jsonb(x) AS j FROM "${table}" x`);
    const m = snap.get(modelName)!;
    for (const { j } of full) {
      const e = m.get(String(j.id));
      if (e) e.row = pgRow(model, j);
    }
  }
  // R10: each owner row carries its join rows' far keys under the MongoDB field's name, inside its hash - so a write to
  // the join table alone is its owner modified. A join row whose owner is not in the snapshot cannot be judged.
  for (const l of LINK_TABLES) {
    if (!pgTables.some((t) => t.table === l.table)) continue;
    const links = await pg.$queryRawUnsafe<Array<{ o: string; k: string[] }>>(
      `SELECT "${l.ownerCol}"::text AS o, array_agg(DISTINCT "${l.keyCol}"::text ORDER BY "${l.keyCol}"::text) AS k FROM "${l.table}" GROUP BY 1`,
    );
    const byOwner = new Map(links.map((x) => [x.o, x.k]));
    const m = snap.get(l.owner);
    if (!m) cannot(`R10: ${l.table} links ${l.owner}, which the PostgreSQL snapshot does not hold`);
    for (const [id, e] of m) {
      const list = byOwner.get(id) ?? [];
      byOwner.delete(id);
      e.sha = crypto.createHash("sha256").update(`${e.sha}|${l.field}=${JSON.stringify(list)}`).digest("hex");
      if (e.row) e.row[l.field] = list;
    }
    if (byOwner.size) cannot(`R10: ${l.table} holds rows for ${byOwner.size} ${l.owner} id(s) no ${l.owner} row has`);
  }
  return snap;
}
const sqlLit = (s: string) => `'${s.replace(/'/g, "''")}'`;

const snapDiffers = (a: Snap, b: Snap) => {
  if (a.size !== b.size) return true;
  for (const [k, ra] of a) {
    const rb = b.get(k);
    if (!rb || ra.size !== rb.size) return true;
    for (const [id, v] of ra) if (rb.get(id)?.sha !== v.sha) return true;
  }
  return false;
};

/** R2 on a whole row: absent and null are one value, so a row whose only change is that is unchanged. */
const r2Key = (r: Row) => JSON.stringify(Object.keys(r).filter((k) => r[k] !== null && r[k] !== undefined).sort().map((k) => [k, r[k]]));

function deltaOf(before: Snap, after: Snap): ArmDelta {
  const delta: ArmDelta = { declared: {}, changedModels: {} };
  for (const model of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const a = before.get(model) ?? new Map();
    const b = after.get(model) ?? new Map();
    const d = { inserted: [] as Row[], deleted: [] as Row[], modified: [] as Array<{ before: Row; after: Row }> };
    let ins = 0, del = 0, mod = 0;
    for (const [id, v] of b) {
      const was = a.get(id);
      if (!was) { ins += 1; if (v.row) d.inserted.push(v.row); }
      else if (was.sha !== v.sha) {
        if (v.row && was.row && r2Key(v.row) === r2Key(was.row)) continue;
        mod += 1;
        if (v.row && was.row) d.modified.push({ before: was.row, after: v.row });
      }
    }
    for (const [id, v] of a) if (!b.has(id)) { del += 1; if (v.row) d.deleted.push(v.row); }
    if (ins || del || mod) delta.changedModels[model] = { inserted: ins, deleted: del, modified: mod };
    if (DECLARED.includes(model)) delta.declared[model] = d;
  }
  return delta;
}

// ---- setup edits, identical on both arms --------------------------------------------------------------
type Arms = { mongo: Db; pg: PgClient };
const fieldOf = (models: DmmfModel[], model: string, field: string) => {
  const m = models.find((x) => x.name === model) ?? cannot(`setup names unknown model ${model}`);
  const f = scalars(m).find((x) => x.name === field) ?? cannot(`setup names unknown field ${model}.${field}`);
  return { m, f };
};
const typed = (type: string, v: unknown) => (type === "DateTime" && typeof v === "string" ? new Date(v) : v);

async function applyEdit(arms: Arms, e: Edit): Promise<() => Promise<void>> {
  // MongoDB
  const mm = mongoModels.find((x) => x.name === e.model) ?? cannot(`setup names unknown model ${e.model}`);
  const coll = arms.mongo.collection(mm.dbName || mm.name);
  const mq = Object.fromEntries(Object.entries(e.where).map(([k, v]) => { const { f } = fieldOf(mongoModels, e.model, k); return [f.dbName || f.name, typed(f.type, v)]; }));
  const docs = await coll.find(mq).toArray();
  if (docs.length !== 1) cannot(`setup ${e.model} ${JSON.stringify(e.where)} matches ${docs.length} MongoDB documents, not 1`);
  const prior = docs[0];
  const mset = Object.fromEntries(Object.entries(e.set).map(([k, v]) => { const { f } = fieldOf(mongoModels, e.model, k); return [f.dbName || f.name, typed(f.type, v)]; }));
  await coll.updateOne({ _id: prior._id }, { $set: mset });
  // PostgreSQL
  const pm = pgModels.find((x) => x.name === e.model)!;
  const table = pm.dbName || pm.name;
  const wh = Object.entries(e.where).map(([k, v], i) => { const { f } = fieldOf(pgModels, e.model, k); return { sql: f.type === "DateTime" ? `"${f.dbName || f.name}" = $${i + 1}` : `"${f.dbName || f.name}"::text = $${i + 1}::text`, v: typed(f.type, v) }; });
  const found = await arms.pg.$queryRawUnsafe<Array<{ id: string; j: Record<string, unknown> }>>(
    `SELECT x."id" AS id, to_jsonb(x) AS j FROM "${table}" x${wh.length ? ` WHERE ${wh.map((w) => w.sql).join(" AND ")}` : ""}`,
    ...wh.map((w) => w.v),
  );
  if (found.length !== 1) cannot(`setup ${e.model} ${JSON.stringify(e.where)} matches ${found.length} PostgreSQL rows, not 1`);
  const cols = Object.entries(e.set).map(([k, v]) => { const { f } = fieldOf(pgModels, e.model, k); return { col: f.dbName || f.name, type: f.type, kind: f.kind, v: typed(f.type, v) }; });
  // An enum column takes its value cast to its own type (the baseline creates each enum under its Prisma name).
  const set = async (vals: unknown[]) => {
    const n = await arms.pg.$executeRawUnsafe(`UPDATE "${table}" SET ${cols.map((c, i) => `"${c.col}" = $${i + 1}${c.kind === "enum" ? `::"${c.type}"` : ""}`).join(", ")} WHERE "id" = $${cols.length + 1}`, ...vals, found[0].id);
    if (n !== 1) cannot(`setup ${e.model}: the PostgreSQL update touched ${n} rows`);
  };
  await set(cols.map((c) => c.v));
  const priorPg = cols.map((c) => { const v = found[0].j[c.col]; return c.type === "DateTime" && typeof v === "string" ? new Date(pgInstant(v) as string) : v; });
  return async () => {
    await coll.replaceOne({ _id: prior._id }, prior);
    await set(priorPg);
  };
}

// ---- #134: a :param's row, looked up on ONE arm by natural key ------------------------------------------
/*
 * The id of the one row `ref` names on `arm`: MongoDB's raw _id (so a nested reference matches an ObjectId
 * field as stored), PostgreSQL's id. The where's fields and values are mapped exactly as applyEdit maps a
 * setup edit's; a value that is itself { model, where } is resolved on the same arm first. Anything but
 * exactly one row is CANNOT ANSWER: a scenario that cannot say which row it means compares nothing.
 */
async function resolveRef(arms: Arms, arm: ArmName, ref: RowRef, at: string): Promise<unknown> {
  const models = arm === "mongo" ? mongoModels : pgModels;
  const m = models.find((x) => x.name === ref.model) ?? cannot(`${at} names unknown model ${ref.model}`);
  const terms: Array<{ col: string; type: string; v: unknown }> = [];
  for (const [k, v] of Object.entries(ref.where)) {
    const f = scalars(m).find((x) => x.name === k) ?? cannot(`${at} names unknown field ${ref.model}.${k}`);
    terms.push({ col: f.dbName || f.name, type: f.type, v: isRowRef(v) ? await resolveRef(arms, arm, v, `${at}.where.${k}`) : typed(f.type, v) });
  }
  if (arm === "mongo") {
    const docs = await arms.mongo.collection(m.dbName || m.name).find(Object.fromEntries(terms.map((t) => [t.col, t.v]))).limit(2).toArray();
    const refused = rowCountRefusal(at, ref, docs.length, "MongoDB");
    if (refused) cannot(refused);
    return docs[0]._id;
  }
  const wh = terms.map((t, i) => (t.type === "DateTime" ? `"${t.col}" = $${i + 1}` : `"${t.col}"::text = $${i + 1}::text`));
  const rows = await arms.pg.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT x."id"::text AS id FROM "${m.dbName || m.name}" x WHERE ${wh.join(" AND ")} LIMIT 2`,
    ...terms.map((t) => (t.v instanceof ObjectId ? t.v.toHexString() : t.v)),
  );
  const refused = rowCountRefusal(at, ref, rows.length, "PostgreSQL");
  if (refused) cannot(refused);
  return rows[0].id;
}

/** Each :param of a request as `arm`'s own id (a MongoDB _id as its hex string). */
async function armParams(arms: Arms, arm: ArmName, r: RequestSpec, scenario: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [name, ref] of Object.entries(r.params ?? {})) {
    const id = await resolveRef(arms, arm, ref, `scenario ${scenario}, :${name}`);
    out[name] = id instanceof ObjectId ? id.toHexString() : String(id);
  }
  return out;
}

// ---- the requests -------------------------------------------------------------------------------------
type Actor = { id: string; email: string; role: string; companyId: string | null };
async function actorOn(arms: Arms, arm: ArmName, email: string): Promise<Actor> {
  if (arm === "mongo") {
    const u = await arms.mongo.collection("User").findOne({ email });
    if (!u) cannot(`actor ${email} is not on the MongoDB arm`);
    return { id: String(u._id), email, role: String(u.role), companyId: u.companyId ? String(u.companyId) : null };
  }
  const t = pgModels.find((m) => m.name === "User")!.dbName || "User";
  const rows = await arms.pg.$queryRawUnsafe<Array<{ id: string; role: string; company_id: string | null }>>(`SELECT "id", "role"::text AS role, "company_id" FROM "${t}" WHERE "email" = $1`, email);
  if (rows.length !== 1) cannot(`actor ${email} is on the PostgreSQL arm ${rows.length} times`);
  return { id: rows[0].id, email, role: rows[0].role, companyId: rows[0].company_id };
}

/** The arms' frozen clock (run-lane.sh HARNESS_FROZEN_NOW); an `expired` token expired a day before it. */
const ARMS_FROZEN_NOW = Date.parse(process.env.P2_ARMS_FROZEN_NOW || "2026-12-01T12:00:00.000Z");
function mint(actor: Actor, kind: RequestSpec["token"]): string {
  const payload = { id: actor.id, email: actor.email, role: actor.role, companyId: actor.companyId ?? undefined };
  if (kind === "bad-signature") return jwt.sign(payload, `${SECRET}-not-the-arm-secret`, { expiresIn: "1h" });
  if (kind === "expired") {
    const exp = Math.floor((ARMS_FROZEN_NOW - 86_400_000) / 1000);
    return jwt.sign({ ...payload, iat: exp - 3600, exp }, SECRET);
  }
  return jwt.sign(payload, SECRET, { expiresIn: "1h" });
}

/** #141: a multipart request's body as sent - built once per request, the same bytes to both arms (bar a plant). */
type Multipart = { boundary: string; body: Buffer };
async function send(base: string, urlPath: string, r: RequestSpec, token: string | null, extra: Record<string, string>, multipart: Multipart | null): Promise<ArmResponse> {
  const headers: Record<string, string> = { "User-Agent": "p2-write-comparator", ...(r.headers ?? {}), ...extra };
  if (token) headers.Authorization = `Bearer ${token}`;
  let body: string | Buffer | undefined;
  if (multipart) {
    headers["Content-Type"] = multipartContentType(multipart.boundary);
    body = multipart.body;
  } else if (r.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(r.body);
  }
  const res = await fetch(base + urlPath, { method: r.method, headers, body });
  const text = await res.text();
  let parsed: unknown = text;
  try { parsed = JSON.parse(text); } catch { /* not JSON: compared as text */ }
  parsed = fingerprintLarge(parsed);
  const fired = res.headers.get(HOOK_HEADERS.fired);
  const responseHeaders: Record<string, string> = {};
  res.headers.forEach((v, k) => { responseHeaders[k.toLowerCase()] = v; });
  const cookies = res.headers.getSetCookie();
  if (cookies.length) responseHeaders["set-cookie"] = cookies.join("\n");
  return { status: res.status, body: parsed, hooksFired: fired ? fired.split(",").sort() : [], headers: responseHeaders };
}

async function settled(arm: ArmName, arms: Arms): Promise<Snap> {
  const take = () => (arm === "mongo" ? mongoSnapshot(arms.mongo) : pgSnapshot(arms.pg));
  let prev = await take();
  for (let i = 0; i < 20; i += 1) {
    await new Promise((r) => setTimeout(r, 300));
    const next = await take();
    if (!snapDiffers(prev, next)) return next;
    prev = next;
  }
  cannot(`the ${arm} arm's database never settled (still changing after 6s)`);
}

// ---- main -------------------------------------------------------------------------------------------------
const armTrees: Record<string, { sha: string; dirty: boolean }> = {};
async function main() {
  // The arms are who they say they are, on the databases this run snapshots - and (#121) each states the
  // code it serves, its tree's commit measured by serve-arm.ts at boot. An arm that does not is refused.
  for (const [arm, base, provider, db] of [["mongo", MONGO_BASE, "mongodb", MONGO_DB], ["postgres", PG_BASE, "postgresql", PG_DB]] as const) {
    let id: { provider?: string; database?: string; servingTree?: { sha?: unknown; dirty?: unknown } };
    try { id = (await (await fetch(`${base}/__p2/identity`)).json()) as typeof id; } catch (e) { cannot(`the ${arm} arm at ${base} does not answer: ${(e as Error).message}`); }
    if (id.provider !== provider || id.database !== db) cannot(`the ${arm} arm at ${base} is ${id.provider}/${id.database}, not ${provider}/${db}`);
    const t = id.servingTree;
    if (!t || typeof t.sha !== "string" || !/^[0-9a-f]{40}$/.test(t.sha) || typeof t.dirty !== "boolean")
      cannot(`the ${arm} arm at ${base} does not state the git commit it serves (servingTree ${JSON.stringify(t ?? null)}); a report must name the code behind each arm`);
    armTrees[arm] = { sha: t.sha, dirty: t.dirty };
  }
  const mc = new MongoClient(MONGO_URL);
  await mc.connect();
  const pg = new PG.PrismaClient({ datasourceUrl: PG_URL });
  const arms: Arms = { mongo: mc.db(MONGO_DB), pg };

  pgTables = (
    await pg.$queryRawUnsafe<Array<{ table: string; has_id: boolean; has_legacy: boolean }>>(
      `SELECT t.table_name AS table,
              EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = t.table_name AND c.column_name = 'id') AS has_id,
              EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = t.table_name AND c.column_name = 'legacy_id') AS has_legacy
         FROM information_schema.tables t WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE' ORDER BY t.table_name`,
    )
  ).map((r) => ({ table: r.table, hasId: r.has_id, hasLegacy: r.has_legacy }));
  for (const t of declaredTables.keys()) if (!pgTables.some((x) => x.table === t)) cannot(`the PostgreSQL arm has no table ${t}`);

  // The MongoDB arm must hold every unique index the client declares on a declared model, or a
  // duplicate scenario compares a property of this harness's copy rather than of MongoDB.
  for (const m of DECLARED) {
    const mm = mongoModels.find((x) => x.name === m)!;
    const want = [...(mm.uniqueIndexes ?? []).map((u) => u.fields), ...(mm.uniqueFields ?? [])];
    const have = (await arms.mongo.collection(mm.dbName || m).listIndexes().toArray().catch(() => [])) as Array<{ key: Record<string, number>; unique?: boolean }>;
    for (const fields of want) {
      const cols = fields.map((f) => scalars(mm).find((x) => x.name === f)?.dbName || f);
      if (!have.some((i) => i.unique && Object.keys(i.key).join() === cols.join())) cannot(`the MongoDB arm's ${m} has no unique index on (${cols.join(", ")}); copy the source's indexes first`);
    }
  }

  // R3: fixture rows by their MongoDB _id, on both arms.
  const ids: Record<ArmName, IdNames> = { mongo: new Map(), postgres: new Map() };
  const start = { mongo: await mongoSnapshot(arms.mongo), postgres: await pgSnapshot(arms.pg) };
  for (const [model, rows] of start.mongo) if (!model.startsWith("?")) for (const id of rows.keys()) ids.mongo.set(id, fixtureName(model, id));
  for (const t of pgTables.filter((x) => x.hasLegacy && x.hasId)) {
    const model = tableModel.get(t.table);
    if (!model) continue;
    for (const r of await pg.$queryRawUnsafe<Array<{ id: string; l: string }>>(`SELECT "id"::text AS id, "legacy_id" AS l FROM "${t.table}" WHERE "legacy_id" IS NOT NULL`)) {
      ids.postgres.set(r.id, fixtureName(model.name, r.l));
    }
  }
  const startingPoint: Record<string, { mongo: number; postgres: number }> = {};
  for (const m of [...new Set([...start.mongo.keys(), ...start.postgres.keys()])].sort()) {
    const a = start.mongo.get(m)?.size ?? 0;
    const b = start.postgres.get(m)?.size ?? 0;
    if (a || b) startingPoint[m] = { mongo: a, postgres: b };
  }
  for (const [m, c] of Object.entries(startingPoint)) if (!m.startsWith("?") && c.mongo !== c.postgres) cannot(`the arms do not start from the same fixture: ${m} has ${c.mongo} documents and ${c.postgres} rows`);

  // Actors are read per request (a setup edit may change a role); tokens are minted once per scenario,
  // per arm, per actor and kind, so a logout and the request after it carry the same token.
  const actor = async (arm: ArmName, name: string | null) => {
    if (!name) return null;
    const spec = file.actors[name] ?? cannot(`unknown actor ${name}`);
    return actorOn(arms, arm, spec.email);
  };

  const judged: ScenarioJudgement[] = [];
  const tagsMet = new Map<string, string[]>();
  const plantFired = { mongo: [] as string[], postgres: [] as string[] };
  // R8: the state each scenario starts from must be the state the previous one ended in.
  let lastAfter: Record<ArmName, Snap> = start;
  for (const sc of file.scenarios) {
    const entry = { mongo: await settled("mongo", arms), postgres: await settled("postgres", arms) };
    const between: Difference[] = [];
    for (const arm of ARMS) {
      for (const [m, c] of Object.entries(deltaOf(lastAfter[arm], entry[arm]).changedModels)) {
        between.push({ where: `between scenarios, before ${sc.name}: ${m}`, rule: "R8 nothing changes between scenarios", mongo: arm === "mongo" ? c : "(unchanged)", postgres: arm === "postgres" ? c : "(unchanged)" });
      }
    }
    const undo: Array<() => Promise<void>> = [];
    for (const e of sc.setup ?? []) undo.push(await applyEdit(arms, e));
    const before = sc.setup?.length ? { mongo: await settled("mongo", arms), postgres: await settled("postgres", arms) } : entry;
    const obs = {} as Record<ArmName, ArmObservation>;
    const responses: Record<ArmName, ArmResponse[]> = { mongo: [], postgres: [] };
    const tokens = new Map<string, string>();
    const from = Date.now();
    for (const r of sc.requests) {
      // #141: the multipart body, built ONCE for both arms; the boundary is the scenario parts' own.
      let multipart: Multipart | null = null;
      let plantedMultipart: Multipart | null = null;
      if (r.multipart) {
        const parts = resolvedParts(r.multipart);
        const boundary = boundaryFor(parts);
        multipart = { boundary, body: encodeMultipart(parts, boundary) };
        const flipped = PLANT === "upload-byte-flipped" ? flipLastByteOfFirstFile(parts) : null;
        if (flipped) plantedMultipart = { boundary, body: encodeMultipart(flipped, boundary) };
      }
      // #134: each arm's own ids for the request's :params, looked up immediately before ITS request.
      let mongoIds: Record<string, string> = {};
      for (const arm of ARMS) {
        const extra: Record<string, string> = {};
        if (sc.fault) extra[HOOK_HEADERS.fault] = sc.fault;
        else if (PLANT === "5xx-both") extra[HOOK_HEADERS.fault] = "Facility.create";
        if (PLANT && PLANT !== "5xx-both" && !RUNNER_PLANTS.includes(PLANT) && arm === "postgres") extra[HOOK_HEADERS.plant] = PLANT;
        let ids = await armParams(arms, arm, r, sc.name);
        if (arm === "mongo") mongoIds = ids;
        else if (PLANT === "param-mongo-id-on-both" && r.params && Object.keys(r.params).length) {
          ids = mongoIds;
          plantFired.postgres.push(`plant:${PLANT}`);
        }
        let token: string | null = null;
        const who = await actor(arm, r.actor);
        if (who) {
          const k = `${arm}|${r.actor}|${r.token ?? "valid"}`;
          if (!tokens.has(k)) tokens.set(k, mint(who, r.token));
          token = tokens.get(k)!;
        }
        let sent = multipart;
        if (arm === "postgres" && plantedMultipart) {
          sent = plantedMultipart;
          plantFired.postgres.push(`plant:${PLANT}`);
        }
        const res = await send(arm === "mongo" ? MONGO_BASE : PG_BASE, fillPath(r.path, ids), r, token, extra, sent);
        responses[arm].push(res);
        plantFired[arm].push(...res.hooksFired);
      }
    }
    const to = Date.now();
    if ((PLANT === "link-extra-on-postgres" || PLANT === "link-only-on-postgres") && !plantFired.postgres.length) {
      const l = LINK_TABLES.find((x) => DECLARED.includes(x.owner)) ?? cannot(`${PLANT}: no declared model has a link list`);
      const had = new Set(before.postgres.get(l.owner)?.keys() ?? []);
      const now = await arms.pg.$queryRawUnsafe<Array<{ id: string }>>(`SELECT "id"::text AS id FROM "${pgModels.find((x) => x.name === l.owner)!.dbName || l.owner}" ORDER BY 1`);
      const target = PLANT === "link-extra-on-postgres" ? now.find((x) => !had.has(x.id)) : now.find((x) => had.has(x.id));
      if (target) {
        const n = await arms.pg.$executeRawUnsafe(
          `INSERT INTO "${l.table}" ("${l.ownerCol}", "${l.keyCol}") SELECT $1, f."id" FROM "${l.farTable}" f WHERE NOT EXISTS (SELECT 1 FROM "${l.table}" j WHERE j."${l.ownerCol}" = $1 AND j."${l.keyCol}" = f."id") ORDER BY f."id" LIMIT 1`,
          target.id,
        );
        if (n === 1) plantFired.postgres.push(`plant:${PLANT}`);
      }
    }
    const after = { mongo: await settled("mongo", arms), postgres: await settled("postgres", arms) };
    for (const arm of ARMS) {
      const delta = deltaOf(before[arm], after[arm]);
      const inserted = Object.fromEntries(Object.entries(delta.declared).map(([m, d]) => [m, d.inserted]));
      nameNewRows(inserted, file.naturalKeys, ids[arm], Object.fromEntries(DECLARED.map((m) => [m, SHAPES[m]?.clockFields ?? []])));
      obs[arm] = { responses: responses[arm], delta, window: { from, to } };
    }
    for (const u of undo.reverse()) await u();
    lastAfter = after;
    if (undo.length) {
      const back = { mongo: await settled("mongo", arms), postgres: await settled("postgres", arms) };
      for (const arm of ARMS) {
        const leftover = Object.keys(deltaOf(after[arm], back[arm]).changedModels).filter((m) => !(sc.setup ?? []).some((e) => e.model === m));
        if (leftover.length) cannot(`reverting ${sc.name}'s setup changed ${leftover.join(", ")} on the ${arm} arm`);
        const net = deltaOf(entry[arm], back[arm]).changedModels;
        for (const e of sc.setup ?? []) if (net[e.model] && !obs[arm].delta.changedModels[e.model]) cannot(`reverting ${sc.name}'s setup did not restore ${e.model} on the ${arm} arm`);
      }
      lastAfter = back;
    }
    const j = judgeScenario({ name: sc.name, covers: sc.covers, fault: sc.fault, requests: sc.requests }, obs, ids, SHAPES, DECLARED);
    if (between.length) {
      j.differences.unshift(...between);
      j.verdict = "FAIL";
    }
    judged.push(j);
    for (const tag of sc.covers) if (tagMet(tag, sc, obs, j)) tagsMet.set(tag, [...(tagsMet.get(tag) ?? []), sc.name]);
    process.stderr.write(`${j.verdict} ${sc.name}  ${j.requests.map((r) => `${r.status.mongo}/${r.status.postgres} ${r.response}`).join("; ")}  delta ${JSON.stringify(j.delta.declared)}${j.differences.length ? `  ${j.differences.length} difference(s)` : ""}\n`);
  }
  // R8 after the last scenario: a quiet period, then nothing may have changed since it ended.
  await new Promise((r) => setTimeout(r, FINAL_QUIET_MS));
  const final = { mongo: await settled("mongo", arms), postgres: await settled("postgres", arms) };
  const afterLast: Difference[] = [];
  for (const arm of ARMS) {
    for (const [m, c] of Object.entries(deltaOf(lastAfter[arm], final[arm]).changedModels)) {
      afterLast.push({ where: `after the last scenario: ${m}`, rule: "R8 nothing changes after the last scenario", mongo: arm === "mongo" ? c : "(unchanged)", postgres: arm === "postgres" ? c : "(unchanged)" });
    }
  }
  await mc.close();
  await pg.$disconnect();

  // ---- coverage: the binding's tags, met by what the arms answered ----------------------------------
  const known = new Set([...COVERS.required, ...Object.keys(COVERS.excluded)]);
  const unknownTags = [...new Set(file.scenarios.flatMap((s) => s.covers))].filter((t) => !known.has(t)).sort();
  const missing = COVERS.required.filter((t) => !tagsMet.has(t));
  const pinnedNotHeld = Object.entries(COVERS.excluded)
    .filter(([, x]) => x.pinnedBy && judged.find((j) => j.name === x.pinnedBy)?.verdict !== "PASS")
    .map(([t, x]) => `${t} (pinned by ${x.pinnedBy})`);
  const failed = judged.filter((j) => j.verdict === "FAIL").map((j) => j.name);
  let plant: { name: string; landed: boolean; evidence: Record<ArmName, string[]> } | null = null;
  if (PLANT) {
    const uniq = (a: string[]) => [...new Set(a)].sort();
    const evidence = { mongo: uniq(plantFired.mongo), postgres: uniq(plantFired.postgres) };
    const landed =
      PLANT === "5xx-both"
        ? evidence.mongo.includes("fault:Facility.create") && evidence.postgres.includes("fault:Facility.create")
        : evidence.postgres.includes(`plant:${PLANT}`) && !evidence.mongo.some((x) => x.startsWith("plant:"));
    plant = { name: PLANT, landed, evidence };
  }
  const pass = !failed.length && !missing.length && !unknownTags.length && !pinnedNotHeld.length && !afterLast.length;
  const verdict = plant && !plant.landed ? "PLANT DID NOT LAND" : pass ? "PASS" : "FAIL";
  const exit = verdict === "PLANT DID NOT LAND" ? 3 : pass ? 0 : 1;

  const report = {
    tool: "p2-write-comparator (scripts/p2/write-comparator/run.ts)",
    verdict,
    exitCode: exit,
    lane: file.lane,
    // #121: the code each arm served - its tree's commit and whether it was dirty, measured by the arm.
    trees: armTrees,
    route: BINDING.route,
    scenariosFile: path.relative(API_ROOT, SCENARIOS).split(path.sep).join("/"),
    scenariosSha256: crypto.createHash("sha256").update(scenarioText).digest("hex"),
    declaredModels: { source: `${INVENTORY} observed.models + conditionalModels of ${BINDING.route} (bindings.ts)`, models: DECLARED },
    rules: {
      R1: "a 5xx on both arms is never identical; only a declared fault proven fired on both arms is classed declared-fault-5xx",
      R2: "row translation: absent = null (also when deciding whether a MongoDB document changed at all)",
      R3: { rule: "ids by natural key, also inside Json columns, response bodies and headers; fixture rows by MongoDB _id (PostgreSQL legacy_id)", naturalKeys: file.naturalKeys },
      R4: {
        rule: "db-clock: @default(now()) and @updatedAt columns, read from both clients' DMMF, masked to a token naming every (row, column) holding the same instant; each instant must lie in the scenario's measured window plus the tolerance",
        toleranceMs: DB_CLOCK_TOLERANCE_MS,
        columns: Object.fromEntries(DECLARED.map((m) => [m, SHAPES[m].clockFields])),
      },
      R5: "scope: any change to a model outside the declared set fails by name (every table and collection is snapshotted)",
      R6: { rule: "only the PostgreSQL-only columns registered in translation-added.json are not compared; a created row carries legacyId = NULL, a modified row keeps its legacyId", register: Object.fromEntries(DECLARED.map((m) => [m, REGISTER[m] ?? {}])) },
      R7: { rule: "every response header is compared except this register", notCompared: HEADERS_NOT_COMPARED },
      R8: { rule: "the state a scenario starts from is the state the previous one ended in (setup edits apart, which are reverted and proven), and nothing changes in a quiet period after the last", finalQuietMs: FINAL_QUIET_MS },
      // R10 (#204): named only when a declared model has a link list (LINK_LISTS: User, UtilityCompany, PromoCode). That
      // is not "no earlier report changes": every route declaring User - the eight tenant writes (#203) among them - now
      // carries rules.R10 in its report header, and its User rows compare utilityCompanyIds as a set. Latent risk: a
      // MongoDB User with no utilityCompanyIds field against PostgreSQL's folded [] - R2 (absent = null) does not make
      // absent equal [], so such a row would differ; no committed fixture User has been seen to lack it.
      ...(DECLARED.some((m) => SHAPES[m]?.linkLists?.length) ? { R10: { rule: "a MongoDB scalar list PostgreSQL keeps as a join table (LINK_LISTS, src/lib/postgres-translated-fields.ts) is compared as a set of id names: on PostgreSQL the join rows are folded into their owner row and its hash (a join-table write is its owner modified), and the join table is not a model of its own", lists: Object.fromEntries(DECLARED.filter((m) => SHAPES[m]?.linkLists?.length).map((m) => [m, SHAPES[m].linkLists])) } } : {}),
      checksums: "PostgreSQL arm: sha256(to_jsonb(row)) computed inside PostgreSQL; MongoDB arm: sha256 of each document's canonical EJSON",
      R9: LARGE_FIELD_RULE,
      maskedOtherwise: "nothing",
    },
    // #141: the committed files the scenario file's multipart parts send, by fingerprint (only when it sends any).
    ...(Object.keys(FIXTURE_FILES).length ? { fixtureFiles: FIXTURE_FILES } : {}),
    startingPoint,
    coverage: {
      source: "bindings.ts (derived from src/middlewares/auth.ts, src/utils/company-access.ts, the UserRole enum, the route's zod schema, and the handler branches named there)",
      required: COVERS.required,
      excluded: COVERS.excluded,
      auxiliaryRequests: BINDING.auxiliary,
      metBy: Object.fromEntries([...tagsMet.entries()].sort(([a], [b]) => a.localeCompare(b))),
      missing,
      unknownTags,
      pinnedExclusionsNotHeld: pinnedNotHeld,
    },
    afterLastScenario: afterLast,
    plant,
    failedScenarios: failed,
    scenarios: judged,
  };
  fs.writeFileSync(REPORT!, JSON.stringify(report, null, 2) + "\n", "utf8");
  process.stderr.write(`p2-write-comparator: ${verdict} (${judged.length} scenario(s), ${failed.length} failed, coverage missing: ${missing.join(", ") || "none"}${unknownTags.length ? `, unknown tags: ${unknownTags.join(", ")}` : ""}${afterLast.length ? `, ${afterLast.length} change(s) after the last scenario` : ""}) -> exit ${exit}\n`);
  process.exit(exit);
}

const FINAL_QUIET_MS = 3000;

/** Whether a scenario was answered as its tag demands, on BOTH arms, at its last (the route's) request. */
function tagMet(tag: string, sc: Scenario, obs: Record<ArmName, ArmObservation>, j: ScenarioJudgement): boolean {
  const last = sc.requests.length - 1;
  const req = sc.requests[last];
  const both = (f: (r: ArmResponse) => boolean) => ARMS.every((arm) => { const r = obs[arm].responses[last]; return Boolean(r) && f(r); });
  const body = (r: ArmResponse) => (r.body && typeof r.body === "object" ? (r.body as Record<string, unknown>) : {});
  const errorHas = (r: ArmResponse, field: string) => r.status === 400 && Boolean(body(r).error && typeof body(r).error === "object" && field in (body(r).error as object));
  const sent = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? (req.body as Record<string, unknown>) : null;
  let m: RegExpMatchArray | null;
  if ((m = tag.match(/^guard:authenticate:([A-Z_]+)$/))) { const code = m[1]; return both((r) => body(r).code === code); }
  if ((m = tag.match(/^guard:writable-company:([A-Z_]+)$/))) { const reason = m[1]; return both((r) => r.status === 403 && body(r).code === "COMPANY_READ_ONLY" && body(r).reason === reason); }
  if ((m = tag.match(/^guard:role:([A-Z_]+)$/))) { const role = m[1]; return both((r) => r.status === 403 && body(r).code === "INSUFFICIENT_PERMISSIONS" && body(r).current === role); }
  if (tag === "validation:body:not-an-object") return (req.body === undefined || typeof req.body !== "object" || Array.isArray(req.body)) && both((r) => r.status === 400);
  if ((m = tag.match(/^validation:([A-Za-z]+):(missing|wrong-type|too-short)$/))) {
    const [, field, kind] = m;
    if (!sent) return false;
    const v = sent[field];
    const shaped = kind === "missing" ? !(field in sent) : kind === "wrong-type" ? field in sent && v !== null && typeof v !== "string" : typeof v === "string";
    return shaped && both((r) => errorHas(r, field));
  }
  if (tag === "handler:2xx") return j.twoXxWithDelta;
  if (tag === "handler:unique-violation-409")return j.requests.some((r) => r.status.mongo === 409 && r.status.postgres === 409);
  if (tag === "handler:audit-write-fails-after-row") {
    return j.requests.some((r) => r.response === "declared-fault-5xx") && (j.delta.declared.Facility?.inserted.length ?? 0) === 1 && (j.delta.declared.AuditLog?.inserted.length ?? 0) === 0;
  }
  if (tag === "handler:text-is-sanitised") {
    const name = sent?.name;
    return typeof name === "string" && both((r) => r.status === 201 && typeof (body(r).data as Record<string, unknown>)?.name === "string" && (body(r).data as Record<string, unknown>).name !== name.trim());
  }
  return false;
}

main().catch((e) => cannot((e as Error).stack || String(e)));
