/*
 * M1c — THE A/B ROUTE COMPARATOR for the Company -> Building -> Unit aggregate.
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/ab-comparator/run.ts \
 *     [--expected=scripts/ab-comparator/expected-differences.json] [--report=<path>] [--record]
 *
 * It puts the SAME logical request to two running harness servers - one serving from MongoDB, one
 * serving from PostgreSQL, both running the application's own routers - and reports every
 * difference BY NAME AND CONTENT: the JSON pointer, the left value and the right value. Not a count.
 *
 * WHAT IT CHECKS BEFORE IT COMPARES ANYTHING, because each of these makes a clean run meaningless:
 *   1. each side's database identity is read out of ITS OWN LIVE CONNECTION, and the two must be
 *      DIFFERENT PROVIDERS. Comparing a database with itself would pass forever;
 *   2. the two sides' route tables must be equal, so "the same request" means the same thing;
 *   3. the declared starting point must have landed, asserted by row counts read back from both
 *      databases, before a single request is sent;
 *   4. coverage: every GET registration the harness serves must be reached by a request plan.
 *      A route reached by none fails the run as loudly as a difference. The coverage claim is
 *      planted with HARNESS_PLANT_ROUTE=1, which registers an N+1th GET on the same aggregate.
 *
 * THE VERDICT IS THE EXIT CODE AND THE REPORT'S OWN `verdict` FIELD, and the two are asserted to
 * agree on every run. Nothing is grepped out of the human half of this output. A comparator that
 * cannot answer - a side down, an identity it cannot read, a reset that did not land - exits 2 and
 * says so, rather than exiting 0 with nothing compared.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { MONEY_POINTERS, NORMALISATION_RULES, normalisePointer, type NormalisationRule } from "./normalisation";
import {
  judgeCoverage,
  judgeExpectedDifferences,
  keyMatches,
  sha256OfLines,
  type ExpectedDifferencesFile,
  type FoundDifference,
} from "./expected-differences-judge";
import { FIXTURE_MODELS, mongoCollectionOf } from "./fixture";
import { readRoutesOfAggregate, type RouteRegistration } from "./route-table";

const API_ROOT = path.resolve(__dirname, "..", "..");
const argv = process.argv.slice(2);
const flag = (name: string) => (argv.find((a) => a.startsWith(`--${name}=`)) || "").split("=").slice(1).join("=");
const EXPECTED_PATH = flag("expected") || path.join(__dirname, "expected-differences.json");
const REPORT_PATH = flag("report") || null;
const RECORD = argv.includes("--record");

const MONGO_BASE = process.env.AB_MONGO_BASE || "http://127.0.0.1:4601";
const POSTGRES_BASE = process.env.AB_POSTGRES_BASE || "http://127.0.0.1:4602";
const MONGO_URL = process.env.AB_MONGO_URL || "mongodb://127.0.0.1:27017/sukaan_ab_mongo";
const POSTGRES_URL = process.env.AB_POSTGRES_URL || "postgresql://sukaan:sukaan@localhost:5432/sukaan_pg_ab";

function cannotAnswer(message: string): never {
  const out = { verdict: "CANNOT ANSWER", reason: message };
  console.log(`\n${JSON.stringify(out, null, 2)}`);
  console.error(`AB-COMPARATOR CANNOT ANSWER: ${message}`);
  process.exit(2);
}

const sha = (v: unknown) => crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");

/** A rule's identity: route AND pointer AND kind, so "this rule matched nothing" names one rule. */
const ruleKey = (r: NormalisationRule) => `${r.kind} ${r.route} ${r.pointer}`;

// ---------------------------------------------------------------------------------------------
// id resolution: the PostgreSQL side's legacy_id, read back from the database.
//
// Ticket 17 forbids APPLICATION code from looking anything up by legacy_id, and this does exactly
// that lookup. Lane 2's ruling of 25 November stands: THE COMPARATOR IS DECLARED HARNESS, and
// ticket 17's check names the exemption in a list a person can read. The two honest forms were a
// declared exemption or a hashed dumped mapping; the exemption was taken, and it is recorded here
// and in the run's report so whoever lands ticket 17 does not have to guess which.
// ---------------------------------------------------------------------------------------------
type IdResolution = {
  /** postgres id -> the Mongo _id its legacy_id carries. */
  byPostgresId: Map<string, { model: string; mongoId: string }>;
  /**
   * MODEL AND Mongo _id -> the postgres id, for building each side's request URLs.
   *
   * KEYED BY THE MODEL TOO, and M2 paid for the lesson: an ObjectId is NOT unique across
   * collections. `UnitLettingGuard` (pm_unit_letting_guards) is a one-row-per-Unit guard whose own
   * `_id` IS the Unit's `_id`, so 34 of this lane's 597 legacy_id values belong to two tables. With
   * the map keyed by the legacy_id alone, the guard loaded after the Unit and overwrote it, and the
   * comparator refused to run with "Unit 6afd5936cb73743928a01e31 has no id on the PostgreSQL side"
   * while every one of the 48 units carried a legacy_id. Measured by
   * scripts/m2/probe-legacy-id-collisions.mjs. M1c's four models have no such pair, so its map is
   * the same map.
   */
  byMongoId: Map<string, { model: string; postgresId: string }>;
  /** A row whose legacy_id is NULL and which the comparison did not create: a difference. */
  nullLegacyIds: Array<{ model: string; postgresId: string }>;
  counts: Record<string, number>;
};

/** The key of the Mongo-id map: the model AND the ObjectId, because an ObjectId is not unique. */
const mongoKey = (model: string, mongoId: string) => `${model}\u0000${mongoId}`;

async function readIdResolution(): Promise<IdResolution> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { PrismaClient } = require(path.join(API_ROOT, "node_modules", ".prisma", "client-postgres"));
  const pg = new PrismaClient({ datasources: { db: { url: POSTGRES_URL } } });
  const byPostgresId = new Map<string, { model: string; mongoId: string }>();
  const byMongoId = new Map<string, { model: string; postgresId: string }>();
  const nullLegacyIds: Array<{ model: string; postgresId: string }> = [];
  const counts: Record<string, number> = {};
  try {
    for (const model of FIXTURE_MODELS) {
      const delegate = pg[model.charAt(0).toLowerCase() + model.slice(1)];
      const rows: Array<{ id: string; legacyId: string | null }> = await delegate.findMany({
        select: { id: true, legacyId: true },
      });
      counts[model] = rows.length;
      for (const row of rows) {
        if (!row.legacyId) {
          nullLegacyIds.push({ model, postgresId: row.id });
          continue;
        }
        byPostgresId.set(row.id, { model, mongoId: row.legacyId });
        byMongoId.set(mongoKey(model, row.legacyId), { model, postgresId: row.id });
      }
    }
  } finally {
    await pg.$disconnect();
  }
  return { byPostgresId, byMongoId, nullLegacyIds, counts };
}

async function readMongoCounts(): Promise<Record<string, number>> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { MongoClient } = require("mongodb");
  const client = new MongoClient(MONGO_URL);
  await client.connect();
  try {
    const db = client.db();
    const counts: Record<string, number> = {};
    // The collection a model is stored in, from the MongoDB client's own DMMF: `Address` is stored
    // in `core_addresses`, and a `find()` on a collection that does not exist answers zero rather
    // than erroring, so taking the name from the model would have compared an empty side quietly.
    for (const model of FIXTURE_MODELS) counts[model] = await db.collection(mongoCollectionOf(model)).countDocuments();
    return counts;
  } finally {
    await client.close();
  }
}

// ---------------------------------------------------------------------------------------------
// The request plans. Declared per route, and built from the fixture's own rows so that the plan
// covers every building and every unit rather than a chosen sample.
// ---------------------------------------------------------------------------------------------
type LogicalRequest = {
  /** The enumerated route path this request exercises, exactly as the harness registers it. */
  route: string;
  /** A name a person can read, used as the difference key. */
  name: string;
  /** Path, with `{Model:mongoId}` placeholders resolved per side. */
  template: string;
  reason: string;
};

type Side = { label: string; base: string; resolve: (model: string, mongoId: string) => string | null; companyId: string };

function buildRequests(
  buildings: Array<{ id: string; name: string }>,
  units: Array<{ id: string; unitNumber: string; buildingId: string | null }>,
): LogicalRequest[] {
  const out: LogicalRequest[] = [];
  out.push({
    route: "/api/v1/admin/buildings",
    name: "the company's buildings, default paging",
    template: "/api/v1/admin/buildings",
    reason: "The list read on the aggregate's root: Company scope, Building rows, and each Building's Unit ids.",
  });
  out.push({
    route: "/api/v1/admin/buildings",
    name: "the company's buildings, page 1 limit 2",
    template: "/api/v1/admin/buildings?page=1&limit=2",
    reason: "The same read with paging, because skip/take are translated by the database and are exactly the kind of thing that moves in a swap.",
  });
  for (const b of buildings) {
    out.push({
      route: "/api/v1/admin/buildings/:buildingId",
      name: `building ${b.name}`,
      template: `/api/v1/admin/buildings/{Building:${b.id}}`,
      reason: "The single-record read, for every building in the fixture rather than one.",
    });
    out.push({
      route: "/api/v1/admin/buildings/:buildingId/units",
      name: `units of ${b.name}`,
      template: `/api/v1/admin/buildings/{Building:${b.id}}/units`,
      reason: "The aggregate's leaf list, ordered by floorNumber then unitNumber: the order is the answer.",
    });
    out.push({
      route: "/api/v1/admin/buildings/:buildingId/location",
      name: `location of ${b.name}`,
      template: `/api/v1/admin/buildings/{Building:${b.id}}/location`,
      reason: "The map-pin read (brief 17, R10-C5). No Address row exists on either side under this fixture, so this compares the not-found answer, which is still an answer both sides must agree on.",
    });
    out.push({
      route: "/api/v1/admin/buildings/:buildingId/report",
      name: `report of ${b.name}`,
      template: `/api/v1/admin/buildings/{Building:${b.id}}/report`,
      reason: "The heaviest read on the aggregate: it aggregates across leases, invoices and payments, all empty on both sides under this fixture. Included because a route that 500s on both sides must be SEEN to, not left out.",
    });
  }
  for (const u of units) {
    if (!u.buildingId) continue;
    out.push({
      route: "/api/v1/admin/buildings/:buildingId/units/:unitId",
      name: `unit ${u.unitNumber} of building ${u.buildingId}`,
      template: `/api/v1/admin/buildings/{Building:${u.buildingId}}/units/{Unit:${u.id}}`,
      reason: "Every unit in the fixture, one request each: the leaf single-record read with its unitTypeCatalog and derived occupancy.",
    });
  }
  return out;
}

function resolveTemplate(template: string, side: Side): string | { unresolved: string } {
  let unresolved: string | null = null;
  const url = template.replace(/\{(\w+):([^}]+)\}/g, (_m, model: string, mongoId: string) => {
    const id = side.resolve(model, mongoId);
    if (!id) {
      unresolved = `${model} ${mongoId} has no id on the ${side.label} side`;
      return "UNRESOLVED";
    }
    return id;
  });
  return unresolved ? { unresolved } : url;
}

// ---------------------------------------------------------------------------------------------
// The comparison. Status and body, by JSON pointer, with the declared rules and nothing else.
// There is no epsilon anywhere in this file.
// ---------------------------------------------------------------------------------------------
type RawDifference = { pointer: string; left: unknown; right: unknown; kind: string; money?: string };

class Comparison {
  readonly differences: RawDifference[] = [];
  readonly rulesUsed = new Set<string>();

  /** `route` is half of every rule's key: /data/[]/id is a Building on one route and a Unit on another. */
  constructor(private readonly ids: IdResolution, private readonly route: string) {}

  private ruleFor(pointer: string): NormalisationRule | undefined {
    const key = normalisePointer(pointer);
    const rule = NORMALISATION_RULES.find((r) => r.route === this.route && r.pointer === key);
    if (rule) this.rulesUsed.add(ruleKey(rule));
    return rule;
  }

  private add(pointer: string, left: unknown, right: unknown, kind: string) {
    const money = MONEY_POINTERS[normalisePointer(pointer)];
    this.differences.push({ pointer, left, right, kind, ...(money ? { money } : {}) });
  }

  compare(pointer: string, left: unknown, right: unknown): void {
    const rule = this.ruleFor(pointer);

    if (rule?.kind === "resolve-id") {
      if (right === null || right === undefined || left === null || left === undefined) {
        if (left !== right) this.add(pointer, left, right, "id present on one side only");
        return;
      }
      const resolved = this.ids.byPostgresId.get(String(right));
      if (!resolved) {
        this.add(pointer, left, right, `UNRESOLVED: the PostgreSQL id ${String(right)} has no legacy_id in the fixture, so WHICH record it is cannot be established`);
        return;
      }
      if (resolved.model !== rule.model)
        this.add(pointer, left, right, `the PostgreSQL id resolves to a ${resolved.model}, and this field is declared to be a ${rule.model}`);
      else if (resolved.mongoId !== String(left))
        this.add(pointer, left, `${String(right)} (legacy_id ${resolved.mongoId})`, "THE TWO IDS DENOTE DIFFERENT RECORDS");
      return;
    }

    if (Array.isArray(left) && Array.isArray(right)) {
      let L = left;
      let R = right;
      if (rule?.kind === "sort-array") {
        // Sorted by the RESOLVED identity, so sorting cannot paper over a wrong member.
        const keyOf = (side: "left" | "right") => (el: unknown) => {
          const raw = el && typeof el === "object" ? (el as Record<string, unknown>)[rule.by] : el;
          if (side === "right") return this.ids.byPostgresId.get(String(raw))?.mongoId ?? `UNRESOLVED:${String(raw)}`;
          return String(raw);
        };
        L = [...left].sort((a, b) => keyOf("left")(a).localeCompare(keyOf("left")(b)));
        R = [...right].sort((a, b) => keyOf("right")(a).localeCompare(keyOf("right")(b)));
      }
      if (L.length !== R.length) this.add(`${pointer}/length`, L.length, R.length, "array length");
      for (let i = 0; i < Math.max(L.length, R.length); i++) this.compare(`${pointer}/${i}`, L[i], R[i]);
      return;
    }

    const bothObjects = left && right && typeof left === "object" && typeof right === "object" && !Array.isArray(left) && !Array.isArray(right);
    if (bothObjects) {
      const l = left as Record<string, unknown>;
      const r = right as Record<string, unknown>;
      for (const key of [...new Set([...Object.keys(l), ...Object.keys(r)])].sort()) {
        const child = `${pointer}/${key}`;
        if (!(key in l)) this.add(child, "(absent)", r[key], "field present on the PostgreSQL side only");
        else if (!(key in r)) this.add(child, l[key], "(absent)", "field present on the MongoDB side only");
        else this.compare(child, l[key], r[key]);
      }
      return;
    }

    // Scalars. Strict equality, for money and for everything else alike.
    if (left === right) return;
    if (typeof left === "number" && typeof right === "number" && Number.isNaN(left) && Number.isNaN(right)) return;
    this.add(pointer, left, right, typeof left === typeof right ? "value" : `type (${typeof left} vs ${typeof right})`);
  }
}

// ---------------------------------------------------------------------------------------------
async function main() {
  const identities: Record<string, { provider: string; serverVersion: string; database: string; probe: string }> = {};
  for (const [label, base] of [["mongo", MONGO_BASE], ["postgres", POSTGRES_BASE]] as const) {
    let res: Response;
    try {
      res = await fetch(`${base}/__harness/identity`);
    } catch (e) {
      return cannotAnswer(`the ${label} side at ${base} is not answering: ${(e as Error).message}`);
    }
    if (!res.ok) return cannotAnswer(`the ${label} side at ${base} would not state its database identity: HTTP ${res.status}`);
    identities[label] = (await res.json()) as (typeof identities)[string];
  }
  if (identities.mongo.provider === identities.postgres.provider)
    return cannotAnswer(
      `both sides report provider=${identities.mongo.provider}, read back from their own live connections. ` +
        "This comparator would be comparing one database with itself, which passes forever and proves nothing.",
    );

  console.log(`left  (MongoDB side):    ${MONGO_BASE}  provider=${identities.mongo.provider} database=${identities.mongo.database} server=${JSON.stringify(identities.mongo.serverVersion)}`);
  console.log(`right (PostgreSQL side): ${POSTGRES_BASE}  provider=${identities.postgres.provider} database=${identities.postgres.database} server=${JSON.stringify(identities.postgres.serverVersion)}`);
  console.log(`both identities were read back out of each side's own live connection, not from its configuration.\n`);

  // ---- route tables must agree ---------------------------------------------------------------
  const tables: Record<string, RouteRegistration[]> = {};
  for (const [label, base] of [["mongo", MONGO_BASE], ["postgres", POSTGRES_BASE]] as const) {
    const res = await fetch(`${base}/__harness/route-table`);
    if (!res.ok) return cannotAnswer(`the ${label} side would not state its route table: HTTP ${res.status}`);
    tables[label] = ((await res.json()) as { routes: RouteRegistration[] }).routes;
  }
  const asLines = (rs: RouteRegistration[]) => rs.map((r) => `${r.method} ${r.path}`).sort();
  if (JSON.stringify(asLines(tables.mongo)) !== JSON.stringify(asLines(tables.postgres)))
    return cannotAnswer(
      "the two sides do not serve the same route table, so 'the same request' has no meaning. " +
        `mongo-only: [${asLines(tables.mongo).filter((l) => !asLines(tables.postgres).includes(l)).join(", ")}] ; ` +
        `postgres-only: [${asLines(tables.postgres).filter((l) => !asLines(tables.mongo).includes(l)).join(", ")}]`,
    );

  const readRoutes = readRoutesOfAggregate(tables.postgres);
  console.log(`route table: ${tables.postgres.length} registrations on each side, ${readRoutes.length} of them read routes of this aggregate.`);

  // ---- the declared starting point must have landed, asserted from both databases -------------
  const ids = await readIdResolution();
  const mongoCounts = await readMongoCounts();
  const mismatched = FIXTURE_MODELS.filter((m) => mongoCounts[m] !== ids.counts[m]);
  if (mismatched.length)
    return cannotAnswer(
      `the two sides do not hold the same starting point, so nothing below would mean anything: ` +
        mismatched.map((m) => `${m} mongo=${mongoCounts[m]} postgres=${ids.counts[m]}`).join(", "),
    );
  console.log(`starting point, read back from both databases: ${FIXTURE_MODELS.map((m) => `${m}=${mongoCounts[m]}`).join(" ")} (equal on both sides)\n`);

  // ---- the request plans ---------------------------------------------------------------------
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { MongoClient } = require("mongodb");
  const mongoClient = new MongoClient(MONGO_URL);
  await mongoClient.connect();
  const mongoDb = mongoClient.db();
  const companies = await mongoDb.collection("Company").find({}).toArray();
  const buildings = await mongoDb.collection("Building").find({}).sort({ name: 1 }).toArray();
  const units = await mongoDb.collection("Unit").find({}).sort({ unitNumber: 1 }).toArray();
  await mongoClient.close();
  if (companies.length !== 1)
    return cannotAnswer(`the fixture holds ${companies.length} companies; every request is scoped to one, so the plan cannot be built`);
  const mongoCompanyId = String(companies[0]._id);
  const postgresCompanyId = ids.byMongoId.get(mongoKey("Company", mongoCompanyId))?.postgresId;
  if (!postgresCompanyId) return cannotAnswer(`the PostgreSQL side has no row whose legacy_id is the fixture's company ${mongoCompanyId}`);

  /*
   * WHICH LANE'S REQUEST PLANS. AB_LANE unset is M1c's, unchanged: the same buildRequests above,
   * the same arguments, in the same order. M2 runs one worker per GROUP of read routes and each
   * group brings its own plan module, because this comparator fails a run in which a served route
   * was reached by no plan - and a worker serves only its own group's routes.
   */
  const LANE = (process.env.AB_LANE || "m1c").toLowerCase();
  let requests: LogicalRequest[];
  if (LANE === "m1c") {
    requests = buildRequests(
      buildings.map((b) => ({ id: String(b._id), name: String(b.name) })),
      units.map((u) => ({ id: String(u._id), unitNumber: String(u.unitNumber), buildingId: u.buildingId ? String(u.buildingId) : null })),
    );
  } else if (LANE === "m2-core-admin") {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const lane = require("./lane-m2-core-admin") as {
      readPlanInputs: (url: string) => Promise<{ subResourceUnits: Array<{ unitNumber: string; why: string }> }>;
      buildCoreAdminRequests: (input: unknown) => LogicalRequest[];
    };
    const inputs = await lane.readPlanInputs(MONGO_URL);
    console.log(
      `lane m2-core-admin: the six sub-resource reads of admin/units are put to ${inputs.subResourceUnits.length} of the ${units.length} ` +
        `units - a declared reduction in RECORDS, never in routes:`,
    );
    for (const u of inputs.subResourceUnits) console.log(`  unit ${u.unitNumber} - ${u.why}`);
    console.log("");
    requests = lane.buildCoreAdminRequests(inputs);
  } else {
    return cannotAnswer(`AB_LANE=${LANE} names no lane of request plans. The known lanes are m1c and m2-core-admin.`);
  }

  const coverage = judgeCoverage(
    readRoutes.map((r) => r.path),
    requests.map((r) => r.route),
  );
  for (const line of coverage.lines) console.log(line);
  for (const t of coverage.twice) console.log(`  (reached by more than one plan, reported not hidden) ${t}`);
  console.log("");

  const sides: Record<"left" | "right", Side> = {
    left: { label: "MongoDB", base: MONGO_BASE, companyId: mongoCompanyId, resolve: (_m, mongoId) => mongoId },
    right: {
      label: "PostgreSQL",
      base: POSTGRES_BASE,
      companyId: postgresCompanyId,
      resolve: (model, mongoId) => {
        const hit = ids.byMongoId.get(mongoKey(model, mongoId));
        return hit && hit.model === model ? hit.postgresId : null;
      },
    },
  };

  // ---- the comparisons ------------------------------------------------------------------------
  const found: FoundDifference[] = [];
  const rulesUsed = new Set<string>();
  const perRequest: Array<{ route: string; name: string; left: string; right: string; status: [number, number]; differences: number }> = [];

  for (const request of requests) {
    const leftUrl = resolveTemplate(request.template, sides.left);
    const rightUrl = resolveTemplate(request.template, sides.right);
    if (typeof leftUrl !== "string" || typeof rightUrl !== "string") {
      const why = typeof leftUrl !== "string" ? leftUrl.unresolved : (rightUrl as { unresolved: string }).unresolved;
      return cannotAnswer(`a request plan could not be resolved to a URL on both sides: ${request.name} - ${why}`);
    }
    const fetchSide = async (side: Side, url: string) => {
      const res = await fetch(`${side.base}${url}`, { headers: { "x-harness-company-id": side.companyId } });
      const text = await res.text();
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        body = { "(unparseable body)": text.slice(0, 2000) };
      }
      return { status: res.status, body };
    };
    const [l, r] = await Promise.all([fetchSide(sides.left, leftUrl), fetchSide(sides.right, rightUrl)]);

    const comparison = new Comparison(ids, request.route);
    if (l.status !== r.status) comparison.differences.push({ pointer: "/(http status)", left: l.status, right: r.status, kind: "HTTP status" });
    comparison.compare("", l.body, r.body);
    for (const used of comparison.rulesUsed) rulesUsed.add(used);

    for (const d of comparison.differences) {
      found.push({
        key: `GET ${request.route} | ${request.name} | ${d.pointer || "/"}`,
        contentSha: sha({ left: d.left, right: d.right, kind: d.kind }),
        pointer: d.pointer || "/",
        kind: d.kind,
        left: d.left,
        right: d.right,
        ...(d.money ? { money: d.money } : {}),
      });
    }
    perRequest.push({ route: request.route, name: request.name, left: leftUrl, right: rightUrl, status: [l.status, r.status], differences: comparison.differences.length });
  }

  // A NULL legacy_id on a row the comparison did not create is a difference (ticket 21). This
  // comparator issues GETs only, so it creates nothing and every one of them is one.
  for (const row of ids.nullLegacyIds)
    found.push({
      key: `fixture | ${row.model} ${row.postgresId} | /legacy_id`,
      contentSha: sha({ model: row.model, kind: "NULL legacy_id on a row the comparison did not create" }),
      pointer: "/legacy_id",
      kind: "NULL legacy_id on a row the comparison did not create",
      left: "(a Mongo ancestor)",
      right: null,
    });

  // A rule that matched nothing is a stale rule, and a stale rule is how an allowlist stops being
  // a measurement.
  const staleRules = NORMALISATION_RULES.map(ruleKey).filter((k) => !rulesUsed.has(k));

  // ---- the judgement -------------------------------------------------------------------------
  console.log(`${perRequest.length} comparisons, ${found.length} difference(s), reported by name and content:\n`);
  for (const d of found) {
    console.log(`  ${d.key}`);
    console.log(`      left  (MongoDB):    ${JSON.stringify(d.left)?.slice(0, 400)}`);
    console.log(`      right (PostgreSQL): ${JSON.stringify(d.right)?.slice(0, 400)}`);
    if (d.money) console.log(`      MONEY: ${d.money} - compared exactly; a money difference is never within an epsilon`);
  }

  if (RECORD) {
    /*
     * --record groups the run's differences into CLASSES by route and pointer, because that is the
     * shape they come in: one fact repeated once per record. Each class is written with its
     * membersSha and a reason reading TO BE WRITTEN BY HAND, and nothing is a declaration until a
     * person has replaced that reason. A recording run therefore exits 2, never 0.
     */
    const byClass = new Map<string, FoundDifference[]>();
    for (const d of found) {
      const route = d.key.split(" | ")[0];
      byClass.set(`${route} ${normalisePointer(d.pointer)}`, [...(byClass.get(`${route} ${normalisePointer(d.pointer)}`) ?? []), d]);
    }
    const file: ExpectedDifferencesFile = {
      note: "RECORDED by run.ts --record. Every class needs a real reason written by hand before it is a declaration rather than a list.",
      differences: {},
      classes: Object.fromEntries(
        [...byClass.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, members]) => {
          const [method, route] = name.split(" ");
          return [
            name,
            {
              reason: "TO BE WRITTEN BY HAND",
              /*
               * `#`, not the WIDE wildcard: an array index is ONE PATH SEGMENT. See keyMatches in
               * expected-differences-judge.ts - written with the wide wildcard, the pattern for
               * `/data/<index>/legacyId` also claimed `/data/0/users/3/legacyId`, so one class
               * swallowed three depths of the same field name and the judge reported ten classes
               * MOVED when nothing at all had moved.
               *
               * `#` IS m2-core-manager's SPELLING, TAKEN RATHER THAN RE-INVENTED. That worker hit
               * the same defect in the same shared function (6 recorded members claiming 96, 29
               * classes MOVED on unchanged data) and fixed it first; two characters for one fix in
               * one function is exactly the thing not to leave behind. Its `keyMatches` is in this
               * tree verbatim.
               *
               * The wide wildcard is NAMED here rather than written out, because a JSON pointer
               * holding one also holds the two characters that END a block comment - which is how
               * this very comment broke the build once, and silently: ts-node failed to compile,
               * the runner said "comparator exit code: 1", and that reads exactly like a FAIL
               * verdict from a run that never happened.
               */
              keyPattern: `${method} ${route} | * | ${normalisePointer(members[0].pointer).split("[]").join("#")}`,
              membersSha: sha256OfLines(members.map((m) => `${m.key}|${m.contentSha}`)),
              members: members.length,
            },
          ];
        }),
      ),
    };
    fs.writeFileSync(EXPECTED_PATH, `${JSON.stringify(file, null, 2)}\n`);
    console.log(`\n--record: wrote ${found.length} difference(s) to ${EXPECTED_PATH}. Exiting 2: a recording run is not a verdict.`);
    process.exit(2);
  }

  if (!fs.existsSync(EXPECTED_PATH)) return cannotAnswer(`the expected-differences file is missing: ${EXPECTED_PATH}`);
  let expected: ExpectedDifferencesFile["differences"];
  let classes: ExpectedDifferencesFile["classes"] = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(EXPECTED_PATH, "utf8")) as ExpectedDifferencesFile;
    expected = parsed.differences ?? {};
    classes = parsed.classes ?? {};
  } catch (e) {
    return cannotAnswer(`the expected-differences file is unreadable: ${(e as Error).message}`);
  }
  const judgement = judgeExpectedDifferences(found, expected, classes);
  console.log(`\nexpected to differ: ${Object.keys(expected).length}, from ${EXPECTED_PATH}`);
  for (const line of judgement.lines) console.log(line);
  if (judgement.unexpected.length) {
    console.log(`\nUNDECLARED DIFFERENCE(S), which is the gate failing:`);
    for (const d of judgement.unexpected) console.log(`  ${d.key}\n      left ${JSON.stringify(d.left)} | right ${JSON.stringify(d.right)}`);
  }
  if (judgement.stale.length) {
    console.log(`\nTHESE NO LONGER DIFFER, so the declaration is stale and comes out by hand:`);
    for (const k of judgement.stale) console.log(`  ${k}`);
  }
  if (judgement.changed.length) {
    console.log(`\nTHESE DIFFER, BUT NOT IN THE WAY DECLARED - the difference itself has changed:`);
    for (const c of judgement.changed) console.log(`  ${c.key}\n      declared ${c.recorded}\n      found    ${c.found}`);
  }
  if (judgement.classesChanged.length) {
    console.log(`
A DECLARED CLASS HAS MOVED - its membership or its content is not what was recorded:`);
    for (const c of judgement.classesChanged)
      console.log(
        `  ${c.name}
      recorded ${c.recordedMembers} member(s), membersSha ${c.recordedSha}
      found    ${c.foundMembers} member(s), membersSha ${c.foundSha}`,
      );
  }
  if (judgement.classesStale.length) {
    console.log(`
THESE DECLARED CLASSES CLAIM NOTHING, so they are stale and come out by hand:`);
    for (const n of judgement.classesStale) console.log(`  ${n}`);
  }
  if (judgement.unhashed.length) {
    console.log(`\nTHESE ARE DECLARED BY NAME WITH NO CONTENT HASH, which is the blind form:`);
    for (const k of judgement.unhashed) console.log(`  ${k}`);
  }
  if (staleRules.length) {
    console.log(`\nNORMALISATION RULES THAT MATCHED NOTHING IN THIS RUN - a rule that matches nothing is not a measurement:`);
    for (const k of staleRules) console.log(`  ${k}`);
  }

  const ok = judgement.ok && coverage.ok && staleRules.length === 0;
  const report = {
    verdict: ok ? "PASS" : "FAIL",
    /*
     * WHICH LANE PRODUCED THIS REPORT. M2 runs several workers over one comparator, so a report
     * that does not say which lane it is cannot be checked against what that lane certified -
     * and m2-core-manager's prove-m1c-unmoved.sh reads exactly this field to assert that a
     * re-proof of M1c really ran in M1c's DEFAULT lane and not in somebody's extension of it.
     * Added here so that script works unchanged against this tree.
     */
    lane: LANE,
    takenAt: new Date().toISOString(),
    sides: identities,
    startingPoint: { mongo: mongoCounts, postgres: ids.counts },
    routeTable: { registrations: tables.postgres.length, readRoutes: readRoutes.map((r) => r.path) },
    coverage: { ok: coverage.ok, unplanned: coverage.unplanned, foreign: coverage.foreign, comparisons: perRequest.length },
    idResolution: {
      how: "the PostgreSQL row's legacy_id, read back from the database by this harness. Ticket 17's no-application-lookup check exempts this path by name: the comparator is declared harness (Lane 2's ruling, 25 November 2026).",
      rows: ids.byPostgresId.size,
      nullLegacyIds: ids.nullLegacyIds.length,
    },
    money: { comparedExactly: true, epsilonUsed: false, pointers: MONEY_POINTERS },
    differences: found,
    judgement: {
      unexpected: judgement.unexpected.map((d) => d.key),
      stale: judgement.stale,
      changed: judgement.changed,
      unhashed: judgement.unhashed,
      classesChanged: judgement.classesChanged,
      classesStale: judgement.classesStale,
      classesDeclared: Object.fromEntries(
        Object.entries(classes ?? {}).map(([n, c]) => [n, { members: found.filter((d) => keyMatches(c.keyPattern, d.key)).length, reason: c.reason }]),
      ),
    },
    staleNormalisationRules: staleRules,
    perRequest,
  };
  if (REPORT_PATH) fs.writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);

  console.log(
    `\ncoverage: ${coverage.ok ? "PASS" : "FAIL"} (${coverage.unplanned.length} read route(s) with no comparison, ${coverage.foreign.length} plan(s) for a route not served)`,
  );
  console.log(
    `A/B comparator verdict: ${ok ? `PASS (${found.length} difference(s), every one declared by name AND content)` : `FAIL (${judgement.unexpected.length} undeclared, ${judgement.stale.length} stale, ${judgement.changed.length} changed, ${judgement.unhashed.length} unhashed, ${judgement.classesChanged.length} class(es) moved, ${judgement.classesStale.length} stale class(es), ${coverage.unplanned.length} uncompared route(s), ${staleRules.length} stale rule(s))`}`,
  );
  console.log(`exit code: ${ok ? 0 : 1}  (the report's verdict field says ${report.verdict}; the two channels agree by construction and the gate asserts it)`);
  if ((report.verdict === "PASS") !== ok) {
    console.error("THE TWO CHANNELS DISAGREE, which is a failure under both readings.");
    process.exit(2);
  }
  process.exit(ok ? 0 : 1);
}

void main().catch((e) => cannotAnswer(`the comparator itself threw: ${(e as Error).stack ?? String(e)}`));
