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
 *   5. (#121) each side states WHICH CODE it serves - its tree's git commit, measured by the harness
 *      from its own tree at boot, and whether that tree was dirty (`servingTree` in
 *      /__harness/identity). A side that does not state it cannot be compared: exit 2. The report
 *      carries both sides' commits (`trees`), so a recording or a verdict names the code behind it.
 *
 * #121, SPLIT LANES: a lane that is a half of a split lane (lanes.ts, lane-split.ts) is judged against
 * its old lane's expected-differences file with the OTHER half's declarations set aside (by the route
 * in their key); every declaration of its own routes is judged exactly as before. `--record` refuses a
 * half: it would rewrite the shared file with half of it.
 *
 * THE VERDICT IS THE EXIT CODE AND THE REPORT'S OWN `verdict` FIELD, and the two are asserted to
 * agree on every run. Nothing is grepped out of the human half of this output. A comparator that
 * cannot answer - a side down, an identity it cannot read, a reset that did not land - exits 2 and
 * says so, rather than exiting 0 with nothing compared.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { assertNormalisationRules, normalisePointer, tiedOrder, type NormalisationRule } from "./normalisation";
import {
  judgeCoverage,
  judgeExpectedDifferences,
  keyMatches,
  sha256OfLines,
  type ExpectedDifferencesFile,
  type FoundDifference,
} from "./expected-differences-judge";
import { laneOrDie, type LogicalRequest } from "./lanes";
import { routeOfKey } from "./lane-split";
import { readRoutesOfAggregate, type RouteRegistration } from "./route-table";

const API_ROOT = path.resolve(__dirname, "..", "..");

/*
 * M2: WHICH LANE this run compares (lanes.ts). `m1c` is the default and is M1c's own four constants
 * - its fixture models, its normalisation rules, its money pointers and its request plans - so a run
 * that sets nothing is the run M1c has always made. Everything below reads these three names exactly
 * as it did when they were imports.
 */
const LANE = laneOrDie(process.env.AB_LANE || "m1c");
const FIXTURE_MODELS = LANE.fixtureModels;
const NORMALISATION_RULES = LANE.rules;
// Review of PR #30: a rule set that could sort an explicit order away in silence is refused before anything is fetched.
try {
  assertNormalisationRules(NORMALISATION_RULES);
} catch (e) {
  console.error(`AB-COMPARATOR CANNOT ANSWER: lane ${LANE.name}: ${(e as Error).message}`);
  process.exit(2);
}
const MONEY_POINTERS = LANE.moneyPointers;
const argv = process.argv.slice(2);
const flag = (name: string) => (argv.find((a) => a.startsWith(`--${name}=`)) || "").split("=").slice(1).join("=");
const EXPECTED_PATH = flag("expected") || path.join(__dirname, "expected-differences.json");
const REPORT_PATH = flag("report") || null;
const RECORD = argv.includes("--record");
/*
 * `--dump-bodies=<dir>` (taken from M2 worker `m2-financial-manager`, where it was built and proved):
 * writes BOTH SIDES' RESPONSE BODY for every comparison, as fetched and before any mask, one file per
 * request. scripts/m2/derive-money-pointers.mjs derives the money map from exactly the bodies the
 * judged run compared. Absent, nothing is written and the run is the run it was.
 */
const DUMP_BODIES = flag("dump-bodies") || null;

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
  /** Mongo _id -> the postgres id, for building each side's request URLs. */
  byMongoId: Map<string, { model: string; postgresId: string }>;
  /** A row whose legacy_id is NULL and which the comparison did not create: a difference. */
  nullLegacyIds: Array<{ model: string; postgresId: string }>;
  counts: Record<string, number>;
};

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
        byMongoId.set(row.legacyId, { model, postgresId: row.id });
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
    /*
     * M2: the collection name is NOT the model name for every model. Phase 0's own tables are mapped
     * (`PmBuildingAttachment` is `pm_building_attachments`, `RentalUnit` is `pm_rental_units`), so a
     * lane states the exceptions and a count taken under the wrong name would read 0 and fail the
     * starting-point assertion with a number that was never about the data.
     */
    for (const model of FIXTURE_MODELS)
      counts[model] = await db.collection(LANE.mongoCollections?.[model] ?? model).countDocuments();
    return counts;
  } finally {
    await client.close();
  }
}

// ---------------------------------------------------------------------------------------------
// The request plans are declared per route and built from the fixture's own rows, so that the plan
// covers every building and every unit rather than a chosen sample. WHICH plans is the lane's
// (lanes.ts); this file resolves them, puts them to both sides and judges the answers.
// ---------------------------------------------------------------------------------------------
type Side = { label: string; base: string; resolve: (model: string, mongoId: string) => string | null; companyId: string };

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

/**
 * A CSV body as `{ header, rows }`, each row an object keyed by the header. RFC 4180 quoting: a
 * field in double quotes may hold commas, newlines and doubled quotes. A row with more or fewer
 * fields than the header keeps them under `(column N)` / is left short, so a malformed line is a
 * visible difference rather than a silent realignment. Every value stays a STRING: nothing is
 * coerced, so `1.50` and `1.5` are different, as they are in the file a person downloads.
 */
function parseCsv(text: string): { header: string[]; rows: Array<Record<string, string>> } {
  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      record.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      record.push(field);
      field = "";
      records.push(record);
      record = [];
    } else field += ch;
  }
  if (field !== "" || record.length) {
    record.push(field);
    records.push(record);
  }
  const header = records.shift() ?? [];
  const rows = records
    .filter((r) => !(r.length === 1 && r[0] === ""))
    .map((r) => Object.fromEntries(r.map((v, i) => [header[i] ?? `(column ${i + 1})`, v])));
  return { header, rows };
}

// ---------------------------------------------------------------------------------------------
// The comparison. Status and body, by JSON pointer, with the declared rules and nothing else.
// There is no epsilon anywhere in this file.
// ---------------------------------------------------------------------------------------------
type RawDifference ={ pointer: string; left: unknown; right: unknown; kind: string; money?: string };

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
    /*
     * M2 worker `m2-admin-reports`: a money pointer may be keyed `<route> <pointer>`, looked up
     * BEFORE the bare pointer. A report group is where one pointer means two things - `/data/total`
     * is a sum of money on one report and a count of rows on another - and a map keyed by pointer
     * alone has to call both money or both not. No lane before this one writes a route-keyed entry,
     * so every earlier lane's tagging is unmoved.
     */
    const np = normalisePointer(pointer);
    const money = MONEY_POINTERS[`${this.route} ${np}`] ?? MONEY_POINTERS[np];
    this.differences.push({ pointer, left, right, kind, ...(money ? { money } : {}) });
  }

  compare(pointer: string, left: unknown, right: unknown): void {
    const rule = this.ruleFor(pointer);

    if (rule?.kind === "resolve-id") {
      if (right === null || right === undefined || left === null || left === undefined) {
        if (left !== right) this.add(pointer, left, right, "id present on one side only");
        return;
      }
      // M2 (m2-pos): a PREFIXED id, "<TAG>:<id>". See `prefixed` in normalisation.ts.
      if (rule.prefixed) {
        const lm = /^([A-Z_]+):(.+)$/.exec(String(left));
        const rm = /^([A-Z_]+):(.+)$/.exec(String(right));
        if (!lm || !rm) {
          this.add(pointer, left, right, "declared a prefixed id (<TAG>:<id>) and at least one side is not of that shape");
          return;
        }
        if (lm[1] !== rm[1]) {
          this.add(pointer, left, right, "THE TWO PREFIXED IDS CARRY DIFFERENT TAGS");
          return;
        }
        left = lm[2];
        right = rm[2];
      }
      const resolved = this.ids.byPostgresId.get(String(right));
      if (!resolved) {
        this.add(pointer, left, right, `UNRESOLVED: the PostgreSQL id ${String(right)} has no legacy_id in the fixture, so WHICH record it is cannot be established`);
        return;
      }
      // M2 (m2-accounting): `model` may be a LIST, for a polymorphic id pointer. See the rule's
      // own declaration in normalisation.ts. A single string behaves exactly as it always did.
      const declaredModels = Array.isArray(rule.model) ? rule.model : [rule.model];
      if (!declaredModels.includes(resolved.model))
        this.add(pointer, left, right, `the PostgreSQL id resolves to a ${resolved.model}, and this field is declared to be ${declaredModels.length === 1 ? `a ${declaredModels[0]}` : `one of ${declaredModels.join(" | ")}`}`);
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
          // `byValue`: the key is a VALUE (an enum, say), compared literally on both sides - never an id.
          if (rule.byValue) return String(raw);
          if (side === "right") return this.ids.byPostgresId.get(String(raw))?.mongoId ?? `UNRESOLVED:${String(raw)}`;
          return String(raw);
        };
        /*
         * M2: with `reportOrder`, the ORDER is reported before it is sorted away - once, as both
         * sides' sequences of RESOLVED identities. See normalisation.ts's note on the rule: an array
         * the handler orders explicitly has an order ADR-018 freezes, and a sort that hid it would
         * turn a real change into silence. M1c's two sort-array rules do not set it, so M1c's run is
         * unmoved.
         */
        if (rule.reportOrder && rule.tiesBy) {
          /*
           * Ticket 58: the order, with each run of rows tied on the handler's ORDER BY keys compared
           * as a set (tiedOrder in normalisation.ts). The declaration counts as used only when it
           * absorbed a tie of two or more, so a tiesBy that never ties fails the run as stale.
           */
          const lt = tiedOrder(left, left.map(keyOf("left")), rule.tiesBy);
          const rt = tiedOrder(right, right.map(keyOf("right")), rule.tiesBy);
          if (lt.tiedGroups + rt.tiedGroups > 0) this.rulesUsed.add(`${ruleKey(rule)} tiesBy`);
          if (lt.missing.length || rt.missing.length)
            this.add(`${pointer}/(ties)`, lt.missing, rt.missing, `an element lacks a declared tiesBy field (${rule.tiesBy.join(", ")}), so its tied group cannot be established`);
          if (JSON.stringify(lt.order) !== JSON.stringify(rt.order))
            this.add(`${pointer}/(order)`, lt.order, rt.order, `ARRAY ORDER, by resolved identity, rows tied on ${rule.tiesBy.join(", ")} compared as sets`);
        } else if (rule.reportOrder) {
          const leftOrder = left.map(keyOf("left"));
          const rightOrder = right.map(keyOf("right"));
          if (JSON.stringify(leftOrder) !== JSON.stringify(rightOrder))
            this.add(`${pointer}/(order)`, leftOrder, rightOrder, rule.byValue ? `ARRAY ORDER, by value of ${rule.by}` : "ARRAY ORDER, by resolved identity");
        }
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


/*
 * THE VOLATILE MASKS, applied to BOTH SIDES before anything is compared. See `mask-volatile` in
 * normalisation.ts for why it exists and what keeps it honest. `[]` in a pointer means every index
 * of that array. The rule is recorded as USED only when it actually replaced something, so a mask
 * whose volatility has gone fails the run as a stale rule.
 */
const MASK = "(masked: volatile — see mask-volatile in normalisation.ts)";
function applyVolatileMasks(route: string, bodies: unknown[]): Set<string> {
  const used = new Set<string>();
  for (const rule of NORMALISATION_RULES) {
    if (rule.kind !== "mask-volatile" || rule.route !== route) continue;
    // MONEY IS NEVER MASKED (added when this rule landed on main, 1 Dec 2026). A mask erases any
    // difference at its pointer, and the rule's honesty rests on the value differing only between
    // two clocks. A money value that differs between two reads of the SAME side is a product
    // fault the comparator must redden on, so a mask aimed at a money pointer is refused loudly
    // rather than applied.
    const moneyTag = MONEY_POINTERS[`${rule.route} ${rule.pointer}`] ?? MONEY_POINTERS[rule.pointer];
    if (moneyTag) {
      throw new Error(
        `mask-volatile on a money pointer (${rule.route} ${rule.pointer}, money: ${moneyTag}): ` +
          "money is never normalised; a volatile money value is a product fault, not a clock.",
      );
    }
    const segments = rule.pointer.split("/").filter(Boolean);
    const set = (node: unknown, at: number): boolean => {
      if (node === null || typeof node !== "object") return false;
      const key = segments[at];
      if (key === "[]") {
        if (!Array.isArray(node)) return false;
        let hit = false;
        for (const el of node) if (set(el, at + 1)) hit = true;
        return hit;
      }
      const obj = node as Record<string, unknown>;
      if (at === segments.length - 1) {
        if (!(key in obj)) return false;
        obj[key] = MASK;
        return true;
      }
      return key in obj ? set(obj[key], at + 1) : false;
    };
    let hit = false;
    for (const body of bodies) if (set(body, 0)) hit = true;
    if (hit) used.add(ruleKey(rule));
  }
  return used;
}

// ---------------------------------------------------------------------------------------------
async function main() {
  type ServingTreeStated = { sha: string; dirty: boolean; dirtyPathCount?: number; dirtyPaths?: string[] };
  const identities: Record<string, { provider: string; serverVersion: string; database: string; probe: string; lane?: string; servingTree?: ServingTreeStated }> = {};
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
  // #121: each side must state the commit it serves, measured from its own tree (serving-tree.ts).
  for (const label of ["mongo", "postgres"] as const) {
    const t = identities[label].servingTree;
    if (!t || typeof t.sha !== "string" || !/^[0-9a-f]{40}$/.test(t.sha) || typeof t.dirty !== "boolean")
      return cannotAnswer(
        `the ${label} side did not state the git commit it serves (/__harness/identity servingTree: ${JSON.stringify(t ?? null)}). ` +
          "A verdict that cannot name the code behind each side is not reproducible; the harness measures it at boot (scripts/postgres-boot/serving-tree.ts).",
      );
  }
  if (identities.mongo.provider === identities.postgres.provider)
    return cannotAnswer(
      `both sides report provider=${identities.mongo.provider}, read back from their own live connections. ` +
        "This comparator would be comparing one database with itself, which passes forever and proves nothing.",
    );

  console.log(`left  (MongoDB side):    ${MONGO_BASE}  provider=${identities.mongo.provider} database=${identities.mongo.database} server=${JSON.stringify(identities.mongo.serverVersion)}`);
  console.log(`right (PostgreSQL side): ${POSTGRES_BASE}  provider=${identities.postgres.provider} database=${identities.postgres.database} server=${JSON.stringify(identities.postgres.serverVersion)}`);
  console.log(`both identities were read back out of each side's own live connection, not from its configuration.`);
  for (const label of ["mongo", "postgres"] as const) {
    const t = identities[label].servingTree!;
    console.log(`${label} side serves git ${t.sha}${t.dirty ? ` from a DIRTY tree (${t.dirtyPathCount ?? "?"} path(s))` : " (clean tree)"}, measured by the harness from its own tree at boot.`);
  }
  console.log("");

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
  if (companies.length !== 1)
    return cannotAnswer(`the fixture holds ${companies.length} companies; every request is scoped to one, so the plan cannot be built`);
  const mongoCompanyId = String(companies[0]._id);
  const postgresCompanyId = ids.byMongoId.get(mongoCompanyId)?.postgresId;
  if (!postgresCompanyId) return cannotAnswer(`the PostgreSQL side has no row whose legacy_id is the fixture's company ${mongoCompanyId}`);

  // The lane builds its plans from the MongoDB side's own rows. The connection stays open until it
  // has, because a lane scoped by a manager's assignments or an owner's ownerships needs those rows.
  let requests: LogicalRequest[];
  try {
    requests = await LANE.plan({ db: mongoDb, companies, buildings, units });
  } finally {
    await mongoClient.close();
  }
  console.log(`lane: ${LANE.name}, ${requests.length} request plan(s) built from the MongoDB side's own rows\n`);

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
        const hit = ids.byMongoId.get(mongoId);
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
    /*
     * M2: THE PRINCIPAL, RESOLVED PER SIDE. A manager's scope is his StaffAssignments' Buildings and
     * an owner's is his Ownerships' Units, and every one of those rows has a DIFFERENT id on the two
     * sides. So the plan declares its principal in MongoDB ids and each side's headers carry its own
     * resolved ids - exactly as a `{Model:mongoId}` placeholder in the path is resolved. An
     * unresolvable principal is a CANNOT ANSWER, never a request sent as somebody else: sending the
     * MongoDB id to the PostgreSQL side would scope that side to nothing and answer `200 []`, which
     * compares identical to an empty answer on the other side and proves nothing.
     */
    let principalError: string | null = null;
    const headersFor = (side: Side): Record<string, string> => {
      const h: Record<string, string> = { "x-harness-company-id": side.companyId };
      const as = request.as;
      if (!as) return h;
      const userId = side.resolve("User", as.userMongoId);
      if (!userId) {
        principalError = `the principal User ${as.userMongoId} has no id on the ${side.label} side`;
        return h;
      }
      h["x-harness-user-id"] = userId;
      h["x-harness-user-role"] = as.role;
      if (as.buildingMongoIds) {
        const resolved: string[] = [];
        for (const b of as.buildingMongoIds) {
          const got = side.resolve("Building", b);
          if (!got) {
            principalError = `the principal's assigned Building ${b} has no id on the ${side.label} side`;
            return h;
          }
          resolved.push(got);
        }
        h["x-harness-building-ids"] = resolved.join(",");
      }
      return h;
    };
    const leftHeaders = headersFor(sides.left);
    const rightHeaders = headersFor(sides.right);
    if (principalError) return cannotAnswer(`a request plan's principal could not be resolved on both sides: ${request.name} - ${principalError}`);
    const fetchSide = async (side: Side, url: string, headers: Record<string, string>) => {
      const res = await fetch(`${side.base}${url}`, { headers });
      const text = await res.text();
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        /*
         * M2 worker `m2-admin-reports`: A CSV BODY IS COMPARED AS ROWS, NOT AS PROSE. The SMS export
         * (`GET /admin/reports/communication/sms-export`) streams `text/csv`, and its first column
         * is each message's id. As one unparseable string the two sides differed on every non-empty
         * export and the difference could only be DECLARED - an id the comparator had no pointer to
         * resolve - which sends a route to a reviewer for a difference that is there by
         * construction. Parsed, the id is `/(csv)/rows/[]/id` and is resolved through legacy_id
         * like any other id, so a wrong record is still a difference and the rest is compared
         * field by field. Only a response whose Content-Type says csv is parsed; anything else
         * that is not JSON stays the string it was, so no earlier lane's comparison moves.
         */
        const contentType = res.headers.get("content-type") || "";
        body = /\bcsv\b/i.test(contentType) ? { "(csv)": parseCsv(text) } : { "(unparseable body)": text.slice(0, 2000) };
      }
      return { status: res.status, body };
    };
    const [l, r] = await Promise.all([fetchSide(sides.left, leftUrl, leftHeaders), fetchSide(sides.right, rightUrl, rightHeaders)]);

    if (DUMP_BODIES) {
      fs.mkdirSync(DUMP_BODIES, { recursive: true });
      const safe = `${perRequest.length + 1}`.padStart(4, "0") + "-" + request.route.replace(/[^A-Za-z0-9]+/g, "_").slice(0, 80);
      fs.writeFileSync(
        path.join(DUMP_BODIES, `${safe}.json`),
        JSON.stringify({ route: request.route, name: request.name, left: { url: leftUrl, status: l.status, body: l.body }, right: { url: rightUrl, status: r.status, body: r.body } }, null, 1) + String.fromCharCode(10),
      );
    }

    // The volatile masks first: a field that differs between two reads of the SAME side cannot be
    // compared between two databases, and a declaration pinned by content could never hold it.
    for (const used of applyVolatileMasks(request.route, [l.body, r.body])) rulesUsed.add(used);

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
  // Ticket 58: a tiesBy is a declaration of its own - stale when no tie of two or more was absorbed.
  const staleRules = NORMALISATION_RULES.flatMap((r) => (r.kind === "sort-array" && r.tiesBy ? [ruleKey(r), `${ruleKey(r)} tiesBy`] : [ruleKey(r)])).filter((k) => !rulesUsed.has(k));

  // ---- the judgement -------------------------------------------------------------------------
  console.log(`${perRequest.length} comparisons, ${found.length} difference(s), reported by name and content:\n`);
  for (const d of found) {
    console.log(`  ${d.key}`);
    console.log(`      left  (MongoDB):    ${JSON.stringify(d.left)?.slice(0, 400)}`);
    console.log(`      right (PostgreSQL): ${JSON.stringify(d.right)?.slice(0, 400)}`);
    if (d.money) console.log(`      MONEY: ${d.money} - compared exactly; a money difference is never within an epsilon`);
  }

  if (RECORD && LANE.split)
    return cannotAnswer(
      `--record refuses lane ${LANE.name}: it is the ${LANE.split.half} half of ${LANE.split.from}, whose declarations share one file. ` +
        "Record into a scratch --expected file and merge the half's entries by hand.",
    );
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
              // `#` for an array index, not `*`: `*` spans `/`, so `/data/*/id` claimed every nested
              // `id` as well as its own six and pinned the wrong membersSha. See keyMatches.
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
  /*
   * #121: a HALF of a split lane sets aside the declarations of the routes the other half owns - by the
   * route in the key (`GET <route> | ...`). A key whose route cannot be read literally is KEPT, so a
   * declaration can only fail here, never vanish. What was set aside is counted in the report.
   */
  const setAside = { differences: 0, classes: 0 };
  if (LANE.split) {
    const { owns } = LANE.split;
    const othersHalf = (key: string) => {
      const route = routeOfKey(key);
      return route !== null && !owns(route);
    };
    expected = Object.fromEntries(Object.entries(expected ?? {}).filter(([k]) => (othersHalf(k) ? (setAside.differences++, false) : true)));
    classes = Object.fromEntries(Object.entries(classes ?? {}).filter(([, c]) => (othersHalf(c.keyPattern) ? (setAside.classes++, false) : true)));
    console.log(
      `\nlane ${LANE.name} is the ${LANE.split.half} half of ${LANE.split.from}: ${setAside.differences} declared difference(s) and ${setAside.classes} class(es) of the other half's routes set aside.`,
    );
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
    takenAt: new Date().toISOString(),
    lane: LANE.name,
    ...(LANE.split ? { splitFrom: LANE.split.from, splitHalf: LANE.split.half, declarationsSetAside: setAside } : {}),
    // #121: the code each side served - its tree's git commit and whether it was dirty, measured by the harness.
    trees: {
      mongo: { sha: identities.mongo.servingTree!.sha, dirty: identities.mongo.servingTree!.dirty },
      postgres: { sha: identities.postgres.servingTree!.sha, dirty: identities.postgres.servingTree!.dirty },
    },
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
