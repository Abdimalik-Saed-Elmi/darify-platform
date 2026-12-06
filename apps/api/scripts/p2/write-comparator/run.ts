/*
 * P2-02 (issue #100) - THE WRITE COMPARATOR: the same write sent to Express-on-MongoDB and to
 * Express-on-PostgreSQL, both built from the same fixture, judged on the RESPONSE and on the
 * RESULTING DATABASE STATE.
 *
 *   ts-node -r tsconfig-paths/register --transpile-only scripts/p2/write-comparator/run.ts \
 *     --scenarios=<scenarios-*.json> --report=<report.json> [--plant=<name>]
 *
 * The two arms are serve-arm.ts, running (one per database) before this starts; run-lane.sh is the
 * from-nothing driver that builds both and runs this. Environment:
 *   P2_MONGO_BASE / P2_PG_BASE   the two arms' base URLs
 *   P2_MONGO_URL                 the MongoDB arm's database, e.g. mongodb://127.0.0.1:27811/p202_mongo?replicaSet=p202
 *   P2_PG_URL                    the PostgreSQL arm's database (its name must start with P2_PG_DB_PREFIX, default p202_)
 *   JWT_SECRET_KEY               the arms' secret: tokens are minted here, per arm, for each actor
 *
 * A SCENARIO IS DATA (scenarios-*.json): its requests (actor, method, path, body, expected status and
 * code), the guard or validation branch it covers, optional setup edits applied identically to both
 * arms before it and reverted after it, and optionally a declared fault (arm-hooks.ts). The write's
 * declared model set is read from P2-01's pinned inventory (scripts/p2/core-writes/inventory.json),
 * not from the scenario file; natural keys and the required refusal tags are the file's. A later slice
 * adds a route by adding a file, not code.
 *
 * PER SCENARIO, ON EACH ARM: a snapshot of EVERY table / collection (a sha256 per row computed INSIDE
 * PostgreSQL over to_jsonb(row); a sha256 per document of canonical EJSON on MongoDB), the requests,
 * a settled second snapshot, the delta between them. The declared models' changed rows are fetched in
 * full and translated to Prisma field-name space; judge.ts compares them (and the responses) under the
 * oracle rules R1-R6 it states. Any change to an undeclared model fails by name.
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
  coverageGate,
  fixtureName,
  judgeScenario,
  nameNewRows,
  type ArmDelta,
  type ArmName,
  type ArmObservation,
  type ArmResponse,
  type IdNames,
  type ModelShape,
  type Row,
  type ScenarioJudgement,
} from "./judge";
import { HOOK_HEADERS, PLANTS } from "./arm-hooks";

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
type DmmfField = { name: string; dbName?: string | null; kind: string; type: string; isList: boolean; isUpdatedAt?: boolean; default?: unknown };
type DmmfModel = { name: string; dbName?: string | null; fields: DmmfField[]; uniqueIndexes?: Array<{ fields: string[] }>; uniqueFields?: string[][] };

// ---- arguments and refusal ---------------------------------------------------------------------------
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const SCENARIOS = arg("scenarios");
const REPORT = arg("report");
const PLANT = arg("plant") ?? null;
const ALL_PLANTS = [...PLANTS, "5xx-both"];

function cannot(why: string): never {
  process.stderr.write(`p2-write-comparator: CANNOT ANSWER - ${why}\n`);
  if (REPORT) fs.writeFileSync(REPORT, JSON.stringify({ verdict: "CANNOT ANSWER", reason: why }, null, 2) + "\n", "utf8");
  process.exit(2);
}
if (!SCENARIOS || !REPORT) cannot("usage: run.ts --scenarios=<file> --report=<file> [--plant=<name>]");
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
  token?: "valid" | "bad-signature";
  method: string;
  path: string;
  body?: unknown;
  expect: { status: number; code?: string };
};
type Scenario = { name: string; covers: string[]; why?: string; setup?: Edit[]; fault?: string; requests: RequestSpec[] };
type ScenarioFile = {
  lane: string;
  route: string;
  inventory: string;
  actors: Record<string, { email: string }>;
  naturalKeys: Record<string, string[]>;
  requiredCovers: string[];
  notApplicable?: Record<string, string>;
  scenarios: Scenario[];
};
const scenarioText = fs.readFileSync(SCENARIOS, "utf8");
const file = JSON.parse(scenarioText) as ScenarioFile;
const names = new Set<string>();
for (const s of file.scenarios) {
  if (names.has(s.name)) cannot(`scenario name ${s.name} is used twice`);
  names.add(s.name);
}

// The declared model set: P2-01's pinned inventory, observed models plus conditional ones.
const inventoryPath = path.resolve(API_ROOT, file.inventory);
const inventory = JSON.parse(fs.readFileSync(inventoryPath, "utf8")) as { writes?: unknown[]; registrations?: unknown[] } & Record<string, unknown>;
type InvEntry = { key: string; observed?: { models: string[] }; conditionalModels?: string[] };
const invEntries = (Object.values(inventory).find((v) => Array.isArray(v) && (v as InvEntry[]).some((e) => e && (e as InvEntry).key === file.route)) ?? []) as InvEntry[];
const invEntry = invEntries.find((e) => e.key === file.route) ?? cannot(`${file.route} is not in ${file.inventory}`);
const DECLARED = [...new Set([...(invEntry.observed?.models ?? []), ...(invEntry.conditionalModels ?? [])])].sort();
if (!DECLARED.length) cannot(`${file.route} has no observed model set in ${file.inventory}`);
for (const m of DECLARED) if (!file.naturalKeys[m]) cannot(`declared model ${m} has no natural key in ${SCENARIOS}`);
for (const s of file.scenarios) for (const r of s.requests) if (`${r.method} ${r.path}` !== file.route && !s.covers.includes("other-route")) cannot(`scenario ${s.name} sends ${r.method} ${r.path}, not ${file.route}`);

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
for (const m of DECLARED) if (!SHAPES[m]) cannot(`declared model ${m} is not a model of both clients`);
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
  return row;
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
  return row;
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
    const keep = declaredCollections.has(name);
    for (const d of await db.collection(name).find({}).toArray()) {
      const id = d._id instanceof ObjectId ? d._id.toHexString() : canonEjson(d._id);
      rows.set(id, { sha: crypto.createHash("sha256").update(canonEjson(d)).digest("hex"), ...(keep && model ? { row: mongoRow(model, d as Record<string, unknown>) } : {}) });
    }
    snap.set(key, rows);
  }
  return snap;
}

let pgTables: Array<{ table: string; hasId: boolean; hasLegacy: boolean }> = [];
async function pgSnapshot(pg: PgClient): Promise<Snap> {
  const snap: Snap = new Map();
  const parts = pgTables.map(
    (t) =>
      `SELECT ${sqlLit(t.table)} AS t, ${t.hasId ? `x."id"::text` : `NULL::text`} AS k, ` +
      `encode(sha256(convert_to(to_jsonb(x)::text, 'UTF8')), 'hex') AS h FROM "${t.table}" x`,
  );
  const rows = parts.length ? await pg.$queryRawUnsafe<Array<{ t: string; k: string | null; h: string }>>(parts.join(" UNION ALL ")) : [];
  for (const t of pgTables) {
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
      else if (was.sha !== v.sha) { mod += 1; if (v.row && was.row) d.modified.push({ before: was.row, after: v.row }); }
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
  const cols = Object.entries(e.set).map(([k, v]) => { const { f } = fieldOf(pgModels, e.model, k); return { col: f.dbName || f.name, type: f.type, v: typed(f.type, v) }; });
  const set = async (vals: unknown[]) => {
    const n = await arms.pg.$executeRawUnsafe(`UPDATE "${table}" SET ${cols.map((c, i) => `"${c.col}" = $${i + 1}`).join(", ")} WHERE "id" = $${cols.length + 1}`, ...vals, found[0].id);
    if (n !== 1) cannot(`setup ${e.model}: the PostgreSQL update touched ${n} rows`);
  };
  await set(cols.map((c) => c.v));
  const priorPg = cols.map((c) => { const v = found[0].j[c.col]; return c.type === "DateTime" && typeof v === "string" ? new Date(pgInstant(v) as string) : v; });
  return async () => {
    await coll.replaceOne({ _id: prior._id }, prior);
    await set(priorPg);
  };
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

async function send(base: string, r: RequestSpec, actor: Actor | null, extra: Record<string, string>): Promise<ArmResponse> {
  const headers: Record<string, string> = { "User-Agent": "p2-write-comparator", ...extra };
  if (actor) {
    const secret = r.token === "bad-signature" ? `${SECRET}-not-the-arm-secret` : SECRET;
    headers.Authorization = `Bearer ${jwt.sign({ id: actor.id, email: actor.email, role: actor.role, companyId: actor.companyId ?? undefined }, secret, { expiresIn: "1h" })}`;
  }
  let body: string | undefined;
  if (r.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(r.body);
  }
  const res = await fetch(base + r.path, { method: r.method, headers, body });
  const text = await res.text();
  let parsed: unknown = text;
  try { parsed = JSON.parse(text); } catch { /* not JSON: compared as text */ }
  const fired = res.headers.get(HOOK_HEADERS.fired);
  return { status: res.status, body: parsed, hooksFired: fired ? fired.split(",").sort() : [] };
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
async function main() {
  // The arms are who they say they are, on the databases this run snapshots.
  for (const [arm, base, provider, db] of [["mongo", MONGO_BASE, "mongodb", MONGO_DB], ["postgres", PG_BASE, "postgresql", PG_DB]] as const) {
    let id: { provider?: string; database?: string };
    try { id = (await (await fetch(`${base}/__p2/identity`)).json()) as typeof id; } catch (e) { cannot(`the ${arm} arm at ${base} does not answer: ${(e as Error).message}`); }
    if (id.provider !== provider || id.database !== db) cannot(`the ${arm} arm at ${base} is ${id.provider}/${id.database}, not ${provider}/${db}`);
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

  const actorCache = new Map<string, Actor>();
  const actor = async (arm: ArmName, name: string | null) => {
    if (!name) return null;
    const spec = file.actors[name] ?? cannot(`unknown actor ${name}`);
    const k = `${arm}|${name}`;
    if (!actorCache.has(k)) actorCache.set(k, await actorOn(arms, arm, spec.email));
    return actorCache.get(k)!;
  };

  const judged: ScenarioJudgement[] = [];
  const plantFired = { mongo: [] as string[], postgres: [] as string[] };
  for (const sc of file.scenarios) {
    const undo: Array<() => Promise<void>> = [];
    const preSetup = sc.setup?.length ? { mongo: await settled("mongo", arms), postgres: await settled("postgres", arms) } : null;
    for (const e of sc.setup ?? []) undo.push(await applyEdit(arms, e));
    const before = { mongo: await settled("mongo", arms), postgres: await settled("postgres", arms) };
    const obs = {} as Record<ArmName, ArmObservation>;
    const responses: Record<ArmName, ArmResponse[]> = { mongo: [], postgres: [] };
    const from = Date.now();
    for (const r of sc.requests) {
      for (const arm of ARMS) {
        const extra: Record<string, string> = {};
        if (sc.fault) extra[HOOK_HEADERS.fault] = sc.fault;
        else if (PLANT === "5xx-both") extra[HOOK_HEADERS.fault] = "Facility.create";
        if (PLANT && PLANT !== "5xx-both" && arm === "postgres") extra[HOOK_HEADERS.plant] = PLANT;
        const res = await send(arm === "mongo" ? MONGO_BASE : PG_BASE, r, await actor(arm, r.actor), extra);
        responses[arm].push(res);
        plantFired[arm].push(...res.hooksFired);
      }
    }
    const to = Date.now();
    const after = { mongo: await settled("mongo", arms), postgres: await settled("postgres", arms) };
    for (const arm of ARMS) {
      const delta = deltaOf(before[arm], after[arm]);
      const inserted = Object.fromEntries(Object.entries(delta.declared).map(([m, d]) => [m, d.inserted]));
      nameNewRows(inserted, file.naturalKeys, ids[arm]);
      obs[arm] = { responses: responses[arm], delta, window: { from, to } };
    }
    for (const u of undo.reverse()) await u();
    if (undo.length) {
      const back = { mongo: await settled("mongo", arms), postgres: await settled("postgres", arms) };
      for (const arm of ARMS) {
        const leftover = Object.keys(deltaOf(after[arm], back[arm]).changedModels).filter((m) => !(sc.setup ?? []).some((e) => e.model === m));
        if (leftover.length) cannot(`reverting ${sc.name}'s setup changed ${leftover.join(", ")} on the ${arm} arm`);
        const net = deltaOf(preSetup![arm], back[arm]).changedModels;
        for (const e of sc.setup ?? []) if (net[e.model]) cannot(`reverting ${sc.name}'s setup did not restore ${e.model} on the ${arm} arm`);
      }
    }
    const j = judgeScenario({ name: sc.name, covers: sc.covers, fault: sc.fault, requests: sc.requests }, obs, ids, SHAPES, DECLARED);
    judged.push(j);
    process.stderr.write(`${j.verdict} ${sc.name}  ${j.requests.map((r) => `${r.status.mongo}/${r.status.postgres} ${r.response}`).join("; ")}  delta ${JSON.stringify(j.delta.declared)}${j.differences.length ? `  ${j.differences.length} difference(s)` : ""}\n`);
  }
  await mc.close();
  await pg.$disconnect();

  const gate = coverageGate(judged, file.requiredCovers);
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
  const pass = !failed.length && !gate.missing.length;
  const verdict = plant && !plant.landed ? "PLANT DID NOT LAND" : pass ? "PASS" : "FAIL";
  const exit = verdict === "PLANT DID NOT LAND" ? 3 : pass ? 0 : 1;

  const report = {
    tool: "p2-write-comparator (scripts/p2/write-comparator/run.ts)",
    verdict,
    exitCode: exit,
    lane: file.lane,
    route: file.route,
    scenariosFile: path.relative(API_ROOT, path.resolve(SCENARIOS!)).split(path.sep).join("/"),
    scenariosSha256: crypto.createHash("sha256").update(scenarioText).digest("hex"),
    declaredModels: { source: `${file.inventory} observed.models + conditionalModels of ${file.route}`, models: DECLARED },
    rules: {
      R1: "a 5xx on both arms is never identical; only a declared fault proven fired on both arms is classed declared-fault-5xx",
      R2: "row translation: absent = null",
      R3: { rule: "ids by natural key, also inside Json columns and response bodies; fixture rows by MongoDB _id (PostgreSQL legacy_id)", naturalKeys: file.naturalKeys },
      R4: {
        rule: "db-clock: @default(now()) and @updatedAt columns, read from both clients' DMMF, masked to a token naming every (row, column) holding the same instant, and each instant checked inside the scenario's wall-clock window",
        slackMs: 120000,
        columns: Object.fromEntries(DECLARED.map((m) => [m, SHAPES[m].clockFields])),
      },
      R5: "scope: any change to a model outside the declared set fails by name (every table and collection is snapshotted)",
      R6: { rule: "translation-added columns are not compared; a created row must carry legacyId = NULL", columns: Object.fromEntries(DECLARED.map((m) => [m, SHAPES[m].translationAdded])) },
      checksums: "PostgreSQL arm: sha256(to_jsonb(row)) computed inside PostgreSQL; MongoDB arm: sha256 of each document's canonical EJSON",
      maskedOtherwise: "nothing",
    },
    startingPoint,
    coverage: { requiredCovers: file.requiredCovers, missing: gate.missing, twoXxWithNonEmptyDelta: gate.twoXxWithDelta, notApplicable: file.notApplicable ?? {} },
    plant,
    failedScenarios: failed,
    scenarios: judged,
  };
  fs.writeFileSync(REPORT!, JSON.stringify(report, null, 2) + "\n", "utf8");
  process.stderr.write(`p2-write-comparator: ${verdict} (${judged.length} scenario(s), ${failed.length} failed, coverage missing: ${gate.missing.join(", ") || "none"}) -> exit ${exit}\n`);
  process.exit(exit);
}

main().catch((e) => cannot((e as Error).stack || String(e)));
