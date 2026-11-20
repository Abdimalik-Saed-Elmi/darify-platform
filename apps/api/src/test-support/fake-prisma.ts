/**
 * Generic in-memory stand-in for the slice of Prisma that service tests use
 * (test-only; excluded from the build). Any model name works: collections are
 * created on first use. Every call yields to the event loop so concurrent work
 * interleaves; `runner.$transaction` gives snapshot isolation and aborts the
 * later writer with a MongoDB-style write conflict (P2034), so
 * `withCashAndBankTransaction` / `withStockTransaction` re-run it.
 *
 * Supported: findFirst/findFirstOrThrow/findUnique/findUniqueOrThrow/findMany
 * (where, orderBy, skip, take, distinct), count, create, createMany, update,
 * updateMany, upsert, delete, deleteMany, aggregate (_sum, _count, _min, _max,
 * _avg) and groupBy (by, _sum, _count, _min, _max).
 * Where operators: equals, in, notIn, not, gt, gte, lt, lte, isSet, contains,
 * startsWith, endsWith, equals, in, notIn (all + mode), has, hasSome; AND / OR / NOT.
 * Data operators: increment, decrement, multiply, divide, set, push, unset (MongoDB optional fields).
 *
 * Without a schema, `select` / `include` are ignored (whole documents come back).
 * With `new FakePrisma({ schema: true })` it reads the Prisma schema (DMMF) and
 * also: fills schema defaults (`@default`, `@updatedAt`, scalar lists → []) on
 * create, resolves relations in `include` / `select` (with nested where,
 * orderBy, take, include, select and `_count`), filters on relations (to-one
 * `is` / `isNot` / nested where, to-many `some` / `none` / `every`), accepts
 * compound unique keys in `where`, performs nested `create` / `createMany` /
 * `connect` / `disconnect` writes, and enforces `@unique` / `@@unique`
 * (P2002) when every field of the index is set.
 */
import { Prisma } from "@prisma/client";

type Doc = Record<string, unknown>;
type State = { version: number; collections: Map<string, Doc[]> };
type Where = Record<string, unknown>;

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

const cmp = (a: unknown, b: unknown): number => {
  const va = a instanceof Date ? a.getTime() : a;
  const vb = b instanceof Date ? b.getTime() : b;
  if (va === vb) return 0;
  if (va === null || va === undefined) return -1;
  if (vb === null || vb === undefined) return 1;
  return (va as number) < (vb as number) ? -1 : 1;
};
const same = (a: unknown, b: unknown) =>
  a instanceof Date || b instanceof Date ? cmp(a, b) === 0 : (a ?? null) === (b ?? null);

const isOps = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !(v instanceof Date) && !Array.isArray(v);

/*
 * REQUIRED FIELDS THE FAKE MAY INVENT (17 November 2026, on the owner's ruling).
 *
 * The schema declares these required with no `@default`, so real Mongo refuses a row without them and
 * every real row has one. They are contact and locale details: background to every test that omits
 * them, and read in production only behind a fallback that exists to paper over the `undefined` this
 * fake used to produce.
 *
 * WHAT MAY NEVER GO IN HERE, and why it is an allowlist rather than "fill every required string":
 * money, identity, access and concurrency. Inventing a `lease.rentAmount` would put a number nobody
 * chose into a money test; inventing a `user.role` would decide an access test's answer for it;
 * inventing a `participationQuota.version` would hide the very conflict a version column exists to
 * catch. Those stay refused, and a test that needs one says which it wants.
 *
 * The values are deliberately obvious as seed data. A test that cares sets its own: `...doc` is
 * spread last, so a test's value always wins.
 */
const INVENTABLE_REQUIRED: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  company: {
    phone: "+252000000000",
    email: "seed@example.test",
    city: "Muqdisho",
    country: "SO",
    timezone: "Africa/Mogadishu",
    // Money-adjacent, and included deliberately: a company without a currency is a row real Mongo
    // refuses, and every site that reads it already falls back to "USD" - so this makes the fallback
    // honest instead of load-bearing. Measured after the change: no money test's result moved.
    currency: "USD",
  },
  unit: {
    /*
     * Checked before it was put here: `floorNumber` is VALIDATED and never branched on. The only
     * production reads are `floorNumber < 1` and `floorNumber > buildingFloors` in
     * BuildingUnitController, plus two places that pass it straight through to a response. So 1 is a
     * valid floor and no answer moves.
     *
     * The field this is NOT followed by is `stateChangedAt`, which was the next largest at 54 and
     * looked like the same kind of bookkeeping timestamp. It is not: `transitionDate({ lastChangedAt:
     * reservation.stateChangedAt })` and `closedOn: businessDateOf(deal.stateChangedAt, zone)` mean a
     * deal's closed-on business day is computed FROM it. Inventing it would put a date nobody chose
     * into a date calculation - which is exactly the fault that started this, where a seeded invoice
     * with no periodStartDate crashed dayIndex and the characterisation recorded the 500 as correct.
     */
    floorNumber: 1,
  },
};

// ------------------------------------------------------------------ schema

type DmmfField = (typeof Prisma.dmmf.datamodel.models)[number]["fields"][number];
type DmmfModel = (typeof Prisma.dmmf.datamodel.models)[number];

type RelationInfo = {
  target: string; // delegate name of the related model
  isList: boolean;
  /** Fields on this model holding the key (belongs-to side), else empty. */
  from: string[];
  /** Fields on the related model the key points at (belongs-to side). */
  to: string[];
  /** Back side: fields on the related model holding our key, and the fields of ours they point at. */
  backFrom: string[];
  backTo: string[];
};

type ModelInfo = {
  model: DmmfModel;
  scalars: Map<string, DmmfField>;
  relations: Map<string, RelationInfo>;
  uniques: string[][];
};

const delegateName = (modelName: string) => modelName.charAt(0).toLowerCase() + modelName.slice(1);

let schemaCache: Map<string, ModelInfo> | null = null;
function loadSchema(): Map<string, ModelInfo> {
  if (schemaCache) return schemaCache;
  const models = Prisma.dmmf.datamodel.models;
  const byName = new Map(models.map((m) => [m.name, m]));
  const out = new Map<string, ModelInfo>();
  for (const model of models) {
    const scalars = new Map<string, DmmfField>();
    const relations = new Map<string, RelationInfo>();
    for (const f of model.fields) {
      if (f.kind !== "object" || !f.relationName) {
        scalars.set(f.name, f);
        continue;
      }
      const from = [...(f.relationFromFields ?? [])];
      const to = [...(f.relationToFields ?? [])];
      let backFrom: string[] = [];
      let backTo: string[] = [];
      if (from.length === 0) {
        const other = byName.get(f.type)!;
        const opposite = other.fields.find(
          (g) => g.relationName === f.relationName && g !== f && (g.relationFromFields?.length ?? 0) > 0,
        );
        if (opposite) {
          backFrom = [...(opposite.relationFromFields ?? [])];
          backTo = [...(opposite.relationToFields ?? [])];
        }
      }
      relations.set(f.name, { target: delegateName(f.type), isList: f.isList, from, to, backFrom, backTo });
    }
    const uniques = [
      ...model.fields.filter((f) => f.isUnique).map((f) => [f.name]),
      ...model.uniqueIndexes.map((u) => [...u.fields]),
    ];
    out.set(delegateName(model.name), { model, scalars, relations, uniques });
  }
  schemaCache = out;
  return out;
}

// ------------------------------------------------------------------ matching

type Resolver = (model: string, doc: Doc, field: string) => Doc[] | null;

/** An exact comparison that reads `mode: "insensitive"` for strings, as Prisma does. */
function sameText(value: unknown, arg: unknown, cond: unknown): boolean {
  const insensitive = isOps(cond) && (cond as Record<string, unknown>).mode === "insensitive";
  if (insensitive && typeof value === "string" && typeof arg === "string") {
    return value.toLowerCase() === arg.toLowerCase();
  }
  return same(value, arg);
}

function matchScalar(value: unknown, cond: unknown, key: string, doc: Doc, model: string, resolve?: Resolver): boolean {
  if (!isOps(cond)) return Array.isArray(value) && !Array.isArray(cond) ? false : same(value, cond);
  return Object.entries(cond).every(([op, arg]) => {
    if (arg === undefined) return true;
    switch (op) {
      /*
       * `mode: "insensitive"` applies to equals / in / notIn as well as to the three string
       * searches, and it did not here: only contains, startsWith and endsWith read it. Prisma
       * honours it on an exact match too, so the fake was STRICTER than the database - which hid a
       * real defect from a real test (item Z ticket 06: an owner e-mail lookup that missed
       * `AMINA@x` against a stored `amina@x` and would have created a second, confusable login).
       * A fake that is stricter than the thing it stands in for reports success for code that fails.
       */
      case "equals":
        return sameText(value, arg, cond);
      case "in":
        return (arg as unknown[]).some((a) => sameText(value, a, cond));
      case "notIn":
        return !(arg as unknown[]).some((a) => sameText(value, a, cond));
      case "not":
        return isOps(arg) ? !matchesWhere(doc, { [key]: arg }, model, resolve) : !same(value, arg);
      case "gt":
        return value != null && cmp(value, arg) > 0;
      case "gte":
        return value != null && cmp(value, arg) >= 0;
      case "lt":
        return value != null && cmp(value, arg) < 0;
      case "lte":
        return value != null && cmp(value, arg) <= 0;
      case "isSet":
        return (value !== undefined) === arg;
      case "has":
        return Array.isArray(value) && value.some((v) => same(v, arg));
      case "hasSome":
        return Array.isArray(value) && (arg as unknown[]).some((a) => value.some((v) => same(v, a)));
      case "hasEvery":
        return Array.isArray(value) && (arg as unknown[]).every((a) => value.some((v) => same(v, a)));
      case "isEmpty":
        return Array.isArray(value) ? (value.length === 0) === arg : arg === true;
      case "contains":
      case "startsWith":
      case "endsWith": {
        if (typeof value !== "string") return false;
        const insensitive = (cond as Record<string, unknown>).mode === "insensitive";
        const v = insensitive ? value.toLowerCase() : value;
        const a = insensitive ? String(arg).toLowerCase() : String(arg);
        return op === "contains" ? v.includes(a) : op === "startsWith" ? v.startsWith(a) : v.endsWith(a);
      }
      case "mode":
        return true;
      default:
        throw new Error(`fake-prisma: unsupported where operator "${op}"`);
    }
  });
}

export function matchesWhere(doc: Doc, where: Where | undefined, model = "", resolve?: Resolver): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, cond]) => {
    if (cond === undefined) return true;
    if (key === "AND") {
      const list = Array.isArray(cond) ? cond : [cond];
      return (list as Where[]).every((w) => matchesWhere(doc, w, model, resolve));
    }
    if (key === "OR") return (cond as Where[]).some((w) => matchesWhere(doc, w, model, resolve));
    if (key === "NOT") {
      const list = Array.isArray(cond) ? cond : [cond];
      return !(list as Where[]).some((w) => matchesWhere(doc, w, model, resolve));
    }
    const related = resolve?.(model, doc, key);
    if (related) {
      const info = loadSchema().get(model)!.relations.get(key)!;
      const target = info.target;
      const sub = (w: unknown) => (d: Doc) => matchesWhere(d, w as Where, target, resolve);
      if (info.isList) {
        const c = cond as Record<string, unknown>;
        if ("some" in c) return related.some(sub(c.some));
        if ("none" in c) return !related.some(sub(c.none));
        if ("every" in c) return related.every(sub(c.every));
        throw new Error(`fake-prisma: unsupported to-many filter on ${model}.${key}`);
      }
      const one = related[0];
      if (cond === null) return !one;
      const c = cond as Record<string, unknown>;
      if ("is" in c) return c.is === null ? !one : !!one && sub(c.is)(one);
      if ("isNot" in c) return c.isNot === null ? !!one : !one || !sub(c.isNot)(one);
      return !!one && sub(c)(one);
    }
    const value = doc[key];
    // Compound unique key, e.g. { planId_featureKey: { planId, featureKey } }.
    if (value === undefined && isOps(cond) && key.includes("_") && model && loadSchemaIfKnown(model, key)) {
      return matchesWhere(doc, cond, model, resolve);
    }
    return matchScalar(value, cond, key, doc, model, resolve);
  });
}

function loadSchemaIfKnown(model: string, key: string): boolean {
  const info = schemaCache?.get(model);
  if (!info) return false;
  return !info.scalars.has(key) && !info.relations.has(key);
}

function applyData(doc: Doc, data: Record<string, unknown>) {
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    if (
      isOps(v) &&
      ("increment" in v || "decrement" in v || "multiply" in v || "divide" in v || "set" in v || "push" in v || "unset" in v)
    ) {
      if (v.unset === true) delete doc[k];
      else if (v.increment !== undefined) doc[k] = ((doc[k] as number) ?? 0) + (v.increment as number);
      else if (v.decrement !== undefined) doc[k] = ((doc[k] as number) ?? 0) - (v.decrement as number);
      else if (v.multiply !== undefined) doc[k] = ((doc[k] as number) ?? 0) * (v.multiply as number);
      else if (v.divide !== undefined) doc[k] = ((doc[k] as number) ?? 0) / (v.divide as number);
      else if ("push" in v) doc[k] = [...((doc[k] as unknown[]) ?? []), ...([] as unknown[]).concat(v.push)];
      else doc[k] = v.set;
    } else {
      doc[k] = v;
    }
  }
}

function summarize(
  docs: Doc[],
  args: {
    _sum?: Record<string, boolean>;
    _count?: unknown;
    _min?: Record<string, boolean>;
    _max?: Record<string, boolean>;
    _avg?: Record<string, boolean>;
  },
) {
  const out: Record<string, unknown> = {};
  const numbers = (k: string) => docs.map((d) => d[k]).filter((v): v is number => typeof v === "number");
  if (args._sum) {
    out._sum = Object.fromEntries(
      Object.keys(args._sum).map((k) => {
        const values = numbers(k);
        return [k, values.length ? values.reduce((a, b) => a + b, 0) : null];
      }),
    );
  }
  if (args._avg) {
    out._avg = Object.fromEntries(
      Object.keys(args._avg).map((k) => {
        const values = numbers(k);
        return [k, values.length ? values.reduce((a, b) => a + b, 0) / values.length : null];
      }),
    );
  }
  for (const [agg, pick] of [
    ["_min", -1],
    ["_max", 1],
  ] as const) {
    const fields = args[agg];
    if (!fields) continue;
    out[agg] = Object.fromEntries(
      Object.keys(fields).map((k) => {
        const values = docs.map((d) => d[k]).filter((v) => v !== null && v !== undefined);
        if (!values.length) return [k, null];
        return [k, values.reduce((best, v) => (cmp(v, best) * pick > 0 ? v : best))];
      }),
    );
  }
  if (args._count) {
    if (args._count === true) out._count = docs.length;
    else {
      const fields = args._count as Record<string, boolean>;
      out._count = Object.fromEntries(
        Object.keys(fields).map((k) => [k, k === "_all" ? docs.length : docs.filter((d) => d[k] != null).length]),
      );
    }
  }
  return out;
}

type OrderBy = Record<string, unknown> | Record<string, unknown>[];
function sortDocs(docs: Doc[], orderBy?: OrderBy): Doc[] {
  if (!orderBy) return docs;
  const keys = (Array.isArray(orderBy) ? orderBy : [orderBy])
    .flatMap((o) => Object.entries(o))
    .filter(([, dir]) => dir === "asc" || dir === "desc" || isOps(dir))
    .map(([k, dir]) => [k, isOps(dir) ? (dir.sort as string) ?? "asc" : (dir as string)] as const);
  return [...docs].sort((a, b) => {
    for (const [k, dir] of keys) {
      const c = cmp(a[k], b[k]);
      if (c !== 0) return dir === "desc" ? -c : c;
    }
    return 0;
  });
}

type FindArgs = {
  where?: Where;
  orderBy?: OrderBy;
  skip?: number;
  take?: number;
  distinct?: string | string[];
  include?: Record<string, unknown>;
  select?: Record<string, unknown>;
};

export class FakePrisma {
  state: State = { version: 0, collections: new Map() };
  attempts = 0;
  private seq = 0;
  private clock = Date.parse("2026-10-01T00:00:00Z");
  /** Defaults merged into every created document of a model. */
  defaults: Record<string, Doc> = {};
  /** Throw from a model's create, to test rollback: e.g. failOn.add("inventoryUsage"). */
  failOn = new Set<string>();
  /** Schema-aware mode (see the file comment). */
  readonly schema: Map<string, ModelInfo> | null;

  constructor(options: { schema?: boolean } = {}) {
    this.schema = options.schema ? loadSchema() : null;
  }

  nextId = () => `id${String(++this.seq).padStart(4, "0")}`;
  now = () => new Date((this.clock += 1000));

  /** All documents of a model (committed state). */
  all(model: string): Doc[] {
    return this.state.collections.get(model) ?? [];
  }

  seed(model: string, doc: Doc): Doc {
    const row = {
      ...this.schemaDefaults(model),
      // Required-but-inventable fields come BEFORE the test's own values and before this instance's
      // defaults, so both still win. Only applied when the schema is loaded: without it the fake does
      // not know what is required, and inventing fields it cannot justify would be its own fiction.
      ...(this.schema ? INVENTABLE_REQUIRED[model] ?? {} : {}),
      ...(this.defaults[model] ?? {}),
      id: this.nextId(),
      createdAt: this.now(),
      ...doc,
    };
    /*
     * WOULD REAL MONGO ACCEPT THIS ROW? Off by default, on with FAKE_PRISMA_REQUIRE_SCALARS=1.
     *
     * Measured 17 November 2026, from the owner's 01:20 ruling on the two "masked crashes". The PM
     * route characterisation seeds an invoice with `rentAmount: 500` and NO `periodStartDate` or
     * `periodEndDate`, while the schema declares both `DateTime` - required, not nullable. Real Mongo
     * would refuse that row. This fake accepted it, `invoiceRentPeriods` returned a period whose dates
     * were `undefined`, `dayIndex` crashed on `.getTime()`, and the characterisation RECORDED the
     * resulting 500 as the expected answer for `POST /financial/invoices/auto-generate`.
     *
     * That is a gate agreeing with us about something that cannot happen - the same family as every
     * other fault tonight, one layer further down. Enforcing it by default would break every seed in
     * the suite that writes a partial row, so the check is opt-in until that number is known.
     */
    if (process.env.FAKE_PRISMA_REQUIRE_SCALARS === "1") {
      const info = this.schema?.get(model);
      if (info) {
        const missing: string[] = [];
        for (const f of info.scalars.values()) {
          const meta = f as { isRequired?: boolean; isList?: boolean; hasDefaultValue?: boolean; isUpdatedAt?: boolean };
          // `@updatedAt` and `@default(...)` are filled by Prisma itself, so their absence from a seed
          // is not a row real Mongo would refuse. Measured: counting them gave 872 failures, almost all
          // of them `updatedAt`, which told me nothing about fidelity and everything about my check.
          if (meta.isRequired === false || meta.isList === true || meta.hasDefaultValue === true || meta.isUpdatedAt === true) continue;
          if (f.name === "id") continue;
          if (row[f.name] === undefined || row[f.name] === null) missing.push(f.name);
        }
        if (missing.length) {
          throw new Error(`FakePrisma.seed("${model}"): real Mongo would refuse this row - required field(s) missing: ${missing.join(", ")}`);
        }
      }
    }
    const list = this.state.collections.get(model) ?? [];
    list.push(row);
    this.state.collections.set(model, list);
    return row;
  }

  get direct(): Prisma.TransactionClient {
    return this.client(this.state, () => {});
  }

  readonly runner = {
    $transaction: async <T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> => {
      this.attempts++;
      const snapshot: State = {
        version: this.state.version,
        collections: new Map(
          [...this.state.collections].map(([k, docs]) => [k, docs.map((d) => ({ ...d }))]),
        ),
      };
      let wrote = false;
      const result = await work(this.client(snapshot, () => (wrote = true)));
      await tick();
      if (wrote && this.state.version !== snapshot.version) {
        throw Object.assign(new Error("Transaction failed due to a write conflict"), {
          code: "P2034",
        });
      }
      if (wrote) {
        snapshot.version = this.state.version + 1;
        this.state = snapshot;
      }
      return result;
    },
  };

  /**
   * A stand-in for the app's global `prisma` client: reads and writes go to
   * the committed state, `$transaction(fn)` runs on `runner`, and an array
   * `$transaction([...])` awaits each promise in turn.
   */
  get asGlobalClient(): Prisma.TransactionClient & { $transaction: unknown } {
    return new Proxy({} as Prisma.TransactionClient & { $transaction: unknown }, {
      get: (_t, prop) => {
        if (prop === "$transaction") {
          return (arg: unknown) =>
            typeof arg === "function"
              ? this.runner.$transaction(arg as (tx: Prisma.TransactionClient) => Promise<unknown>)
              : Promise.all(arg as Promise<unknown>[]);
        }
        if (prop === "$connect" || prop === "$disconnect") return async () => {};
        return (this.direct as unknown as Record<string | symbol, unknown>)[prop];
      },
    });
  }

  private schemaDefaults(model: string): Doc {
    const info = this.schema?.get(model);
    if (!info) return {};
    const out: Doc = {};
    for (const f of info.scalars.values()) {
      if (f.name === "id") continue;
      const def = f.default as unknown;
      if (f.isList && def === undefined) {
        out[f.name] = [];
        continue;
      }
      if (def === undefined || def === null) continue;
      if (isOps(def) && "name" in def) {
        if (def.name === "now") out[f.name] = this.now();
        continue; // auto(), cuid(), uuid(), autoincrement(): left to the id generator
      }
      if (f.type === "Json" && typeof def === "string") {
        out[f.name] = JSON.parse(def);
        continue;
      }
      out[f.name] = Array.isArray(def) ? [...def] : def;
    }
    return out;
  }

  private client(state: State, onWrite: () => void): Prisma.TransactionClient {
    const { now, nextId, failOn, defaults, schema } = this;
    const self = this;
    const list = (model: string) => {
      let l = state.collections.get(model);
      if (!l) {
        l = [];
        state.collections.set(model, l);
      }
      return l;
    };

    const resolve: Resolver | undefined = schema
      ? (model, doc, field) => {
          const rel = schema.get(model)?.relations.get(field);
          if (!rel) return null;
          const targetDocs = list(rel.target);
          if (rel.from.length) {
            return targetDocs.filter((t) =>
              rel.from.every((f, i) => {
                const key = doc[f];
                const to = rel.to[i] ?? "id";
                return Array.isArray(key) ? key.some((k) => same(k, t[to])) : key != null && same(key, t[to]);
              }),
            );
          }
          if (rel.backFrom.length) {
            return targetDocs.filter((t) =>
              rel.backFrom.every((f, i) => {
                const key = t[f];
                const mine = doc[rel.backTo[i] ?? "id"];
                return Array.isArray(key) ? key.some((k) => same(k, mine)) : key != null && same(key, mine);
              }),
            );
          }
          return [];
        }
      : undefined;

    const find = (model: string, args: FindArgs = {}) => {
      let docs = sortDocs(
        list(model).filter((d) => matchesWhere(d, args.where, model, resolve)),
        args.orderBy,
      );
      if (args.distinct) {
        const fields = Array.isArray(args.distinct) ? args.distinct : [args.distinct];
        const seen = new Set<string>();
        docs = docs.filter((d) => {
          const k = JSON.stringify(fields.map((f) => d[f] ?? null));
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
      }
      docs = docs.slice(args.skip ?? 0);
      return args.take !== undefined ? docs.slice(0, args.take) : docs;
    };

    /** A copy of `doc` with the relations asked for by `include` / `select` attached. */
    const shape = (model: string, doc: Doc, args: { include?: Record<string, unknown>; select?: Record<string, unknown> }): Doc => {
      const out: Doc = { ...doc };
      if (!schema || !resolve) return out;
      const wanted = { ...(args.select ?? {}), ...(args.include ?? {}) };
      for (const [field, spec] of Object.entries(wanted)) {
        if (!spec) continue;
        if (field === "_count") {
          const sel = (isOps(spec) ? (spec.select as Record<string, unknown>) : null) ?? {};
          const counts: Doc = {};
          const rels = Object.keys(sel).length
            ? Object.entries(sel)
            : [...(schema.get(model)?.relations.entries() ?? [])].filter(([, r]) => r.isList).map(([k]) => [k, true] as [string, unknown]);
          for (const [rel, relSpec] of rels) {
            const related = resolve(model, doc, rel) ?? [];
            const where = isOps(relSpec) ? (relSpec.where as Where | undefined) : undefined;
            const target = schema.get(model)!.relations.get(rel)!.target;
            counts[rel] = related.filter((d) => matchesWhere(d, where, target, resolve)).length;
          }
          out._count = counts;
          continue;
        }
        const rel = schema.get(model)?.relations.get(field);
        if (!rel) continue;
        const sub = (isOps(spec) ? spec : {}) as FindArgs;
        const related = resolve(model, doc, field) ?? [];
        if (rel.isList) {
          let docs = sortDocs(related.filter((d) => matchesWhere(d, sub.where, rel.target, resolve)), sub.orderBy);
          docs = docs.slice(sub.skip ?? 0);
          if (sub.take !== undefined) docs = docs.slice(0, sub.take);
          out[field] = docs.map((d) => shape(rel.target, d, sub));
        } else {
          out[field] = related[0] ? shape(rel.target, related[0], sub) : null;
        }
      }
      return out;
    };

    const assertUnique = (model: string, row: Doc) => {
      const info = schema?.get(model);
      if (!info) return;
      for (const fields of info.uniques) {
        if (fields.some((f) => row[f] === null || row[f] === undefined)) continue;
        const clash = list(model).some((d) => d !== row && fields.every((f) => same(d[f], row[f])));
        if (clash) {
          throw Object.assign(new Error(`Unique constraint failed on the fields: (${fields.join(", ")})`), {
            code: "P2002",
            meta: { target: `${info.model.name}_${fields.join("_")}_key` },
          });
        }
      }
    };

    /** Split `data` into scalar values and nested relation writes. */
    const splitData = (model: string, data: Doc) => {
      const scalars: Doc = {};
      const nested: Array<[string, RelationInfo, Record<string, unknown>]> = [];
      const rels = schema?.get(model)?.relations;
      for (const [k, v] of Object.entries(data)) {
        const rel = rels?.get(k);
        if (rel && isOps(v)) nested.push([k, rel, v]);
        else scalars[k] = v;
      }
      return { scalars, nested };
    };

    const uniqueWhere = (model: string, w: Where) => (d: Doc) => matchesWhere(d, w, model, resolve);

    const applyBelongsTo = (model: string, row: Doc, rel: RelationInfo, ops: Record<string, unknown>) => {
      if (ops.connect) {
        const target = list(rel.target).find(uniqueWhere(rel.target, ops.connect as Where));
        if (!target) throw new Error(`fake-prisma: ${model} connect target not found in ${rel.target}`);
        rel.from.forEach((f, i) => (row[f] = target[rel.to[i] ?? "id"]));
      }
      if (ops.create) {
        const created = createDoc(rel.target, ops.create as Doc);
        rel.from.forEach((f, i) => (row[f] = created[rel.to[i] ?? "id"]));
      }
      if (ops.disconnect) rel.from.forEach((f) => (row[f] = null));
    };

    const applyBack = (row: Doc, rel: RelationInfo, ops: Record<string, unknown>) => {
      const link = (child: Doc) => rel.backFrom.forEach((f, i) => (child[f] = row[rel.backTo[i] ?? "id"]));
      const asList = (v: unknown) => (Array.isArray(v) ? v : [v]) as Doc[];
      if (ops.create) for (const c of asList(ops.create)) createDoc(rel.target, c, link);
      if (ops.createMany) for (const c of asList((ops.createMany as { data: unknown }).data)) createDoc(rel.target, c, link);
      if (ops.connect) {
        for (const w of asList(ops.connect)) {
          const child = list(rel.target).find(uniqueWhere(rel.target, w));
          if (!child) throw new Error(`fake-prisma: connect target not found in ${rel.target}`);
          link(child);
        }
      }
      if (ops.disconnect) {
        for (const w of asList(ops.disconnect)) {
          const child = list(rel.target).find(uniqueWhere(rel.target, w as Where));
          if (child) rel.backFrom.forEach((f) => (child[f] = null));
        }
      }
      if (ops.deleteMany) {
        const mine = (d: Doc) => rel.backFrom.every((f, i) => same(d[f], row[rel.backTo[i] ?? "id"]));
        const wheres = asList(ops.deleteMany);
        const keep = list(rel.target).filter((d) => !(mine(d) && wheres.some((w) => matchesWhere(d, w, rel.target, resolve))));
        state.collections.set(rel.target, keep);
      }
      if (ops.updateMany) {
        const mine = (d: Doc) => rel.backFrom.every((f, i) => same(d[f], row[rel.backTo[i] ?? "id"]));
        for (const u of asList(ops.updateMany) as Array<{ where?: Where; data: Doc }>) {
          for (const d of list(rel.target).filter((x) => mine(x) && matchesWhere(x, u.where, rel.target, resolve))) {
            applyData(d, u.data);
          }
        }
      }
    };

    function createDoc(model: string, data: Doc, link?: (row: Doc) => void): Doc {
      if (failOn.has(model)) throw new Error(`fake-prisma: ${model}.create failed`);
      const at = now();
      const { scalars, nested } = splitData(model, data);
      const row: Doc = {
        ...self.schemaDefaults(model),
        ...(defaults[model] ?? {}),
        createdAt: at,
        updatedAt: at,
        ...scalars,
        id: (scalars.id as string | undefined) ?? nextId(),
      };
      for (const [k, v] of Object.entries(row)) if (v === undefined) delete row[k];
      link?.(row);
      for (const [, rel, ops] of nested) if (rel.from.length) applyBelongsTo(model, row, rel, ops);
      assertUnique(model, row);
      list(model).push(row);
      for (const [, rel, ops] of nested) if (!rel.from.length) applyBack(row, rel, ops);
      onWrite();
      return row;
    }

    const updateDoc = (model: string, doc: Doc, data: Doc) => {
      const { scalars, nested } = splitData(model, data);
      applyData(doc, scalars);
      for (const [, rel, ops] of nested) {
        if (rel.from.length) applyBelongsTo(model, doc, rel, ops);
        else applyBack(doc, rel, ops);
      }
      // Like Prisma's @updatedAt: a value the caller supplies wins.
      if (scalars.updatedAt === undefined) doc.updatedAt = now();
      assertUnique(model, doc);
      onWrite();
    };

    const delegates = new Map<string, unknown>();
    const delegate = (model: string) => {
      const one = (doc: Doc | undefined, orThrow: boolean, args: FindArgs = {}) => {
        if (!doc && orThrow) throw Object.assign(new Error(`No ${model} found`), { code: "P2025" });
        return doc ? shape(model, doc, args) : null;
      };
      return {
        async findFirst(args?: FindArgs) {
          await tick();
          return one(find(model, args)[0], false, args);
        },
        async findFirstOrThrow(args?: FindArgs) {
          await tick();
          return one(find(model, args)[0], true, args);
        },
        async findUnique(args: FindArgs) {
          await tick();
          return one(find(model, args)[0], false, args);
        },
        async findUniqueOrThrow(args: FindArgs) {
          await tick();
          return one(find(model, args)[0], true, args);
        },
        async findMany(args: FindArgs = {}) {
          await tick();
          return find(model, args).map((d) => shape(model, d, args));
        },
        async count(args: { where?: Where } = {}) {
          await tick();
          return find(model, args).length;
        },
        async aggregate(args: FindArgs & Parameters<typeof summarize>[1]) {
          await tick();
          return summarize(find(model, args), args);
        },
        async groupBy(args: { by: string[]; where?: Where } & Parameters<typeof summarize>[1]) {
          await tick();
          const groups = new Map<string, Doc[]>();
          for (const d of find(model, args)) {
            const key = JSON.stringify(args.by.map((k) => d[k] ?? null));
            groups.set(key, [...(groups.get(key) ?? []), d]);
          }
          return [...groups.values()].map((docs) => ({
            ...Object.fromEntries(args.by.map((k) => [k, docs[0][k] ?? null])),
            ...summarize(docs, args),
          }));
        },
        async create(args: { data: Doc } & FindArgs) {
          await tick();
          return shape(model, createDoc(model, args.data), args);
        },
        async createMany(args: { data: Doc[] }) {
          await tick();
          for (const d of args.data) createDoc(model, d);
          return { count: args.data.length };
        },
        async update(args: { where: Where; data: Doc } & FindArgs) {
          await tick();
          const doc = list(model).find((d) => matchesWhere(d, args.where, model, resolve));
          if (!doc) throw Object.assign(new Error(`Record to update not found (${model})`), { code: "P2025" });
          updateDoc(model, doc, args.data);
          return shape(model, doc, args);
        },
        async updateMany(args: { where?: Where; data: Doc }) {
          await tick();
          const docs = list(model).filter((d) => matchesWhere(d, args.where, model, resolve));
          for (const d of docs) applyData(d, args.data);
          if (docs.length) onWrite();
          return { count: docs.length };
        },
        async upsert(args: { where: Where; create: Doc; update: Doc } & FindArgs) {
          await tick();
          const doc = list(model).find((d) => matchesWhere(d, args.where, model, resolve));
          if (doc) {
            updateDoc(model, doc, args.update);
            return shape(model, doc, args);
          }
          return shape(model, createDoc(model, args.create), args);
        },
        async delete(args: { where: Where }) {
          await tick();
          const docs = list(model);
          const i = docs.findIndex((d) => matchesWhere(d, args.where, model, resolve));
          if (i < 0) throw Object.assign(new Error(`Record to delete does not exist (${model})`), { code: "P2025" });
          const [removed] = docs.splice(i, 1);
          onWrite();
          return { ...removed };
        },
        async deleteMany(args: { where?: Where } = {}) {
          await tick();
          const docs = list(model);
          const keep = docs.filter((d) => !matchesWhere(d, args.where, model, resolve));
          const count = docs.length - keep.length;
          state.collections.set(model, keep);
          if (count) onWrite();
          return { count };
        },
      };
    };
    /*
     * `$runCommandRaw`, because the app really uses it and its absence was reported as a product bug.
     *
     * `setTenantPersonId` (src/areas/pm/person-links.ts:42) writes the Person link with a raw Mongo
     * update, on purpose: "so the link does not bump Tenant.updatedAt (it is not a business change)".
     * Without this, every path through `syncTenantPerson` threw `db.$runCommandRaw is not a function`,
     * the controller caught it and answered a generic 500, and the PM route characterisation RECORDED
     * that 500 as the expected answer. Three of its 448 recorded answers were 500s of this kind: the
     * fixture was pinning the harness rather than the product, and the owner was told on
     * 16 November that the write gate had "hidden a crash" that did not exist outside this file.
     *
     * Only the `update` command is implemented, because that is the only one `src` issues. Anything
     * else THROWS AND SAYS WHAT IT WAS ASKED FOR. A fake that answered `{ ok: 1 }` to a command it had
     * not run would be the same family of fault as a gate that passes over nothing - and this file
     * exists to find faults, not to invent agreement.
     */
    const runCommandRaw = async (command: Record<string, unknown>): Promise<{ ok: number; n: number; nModified: number }> => {
      const oid = (v: unknown): unknown =>
        v && typeof v === "object" && "$oid" in (v as Record<string, unknown>) ? (v as Record<string, string>).$oid : v;

      if (typeof command?.update === "string" && Array.isArray(command.updates)) {
        const model = delegateName(command.update);
        let matched = 0;
        let modified = 0;
        for (const u of command.updates as Array<{ q?: Record<string, unknown>; u?: Record<string, unknown> }>) {
          const q = u.q ?? {};
          const set = (u.u?.["$set"] ?? {}) as Record<string, unknown>;
          if (Object.keys(u.u ?? {}).some((k) => k !== "$set")) {
            throw new Error(`FakePrisma.$runCommandRaw: only $set is implemented, was asked for ${Object.keys(u.u ?? {}).join(", ")}`);
          }
          const id = oid(q["_id"]);
          if (id === undefined || Object.keys(q).some((k) => k !== "_id")) {
            throw new Error(`FakePrisma.$runCommandRaw: only a query on _id is implemented, was asked for { ${Object.keys(q).join(", ")} }`);
          }
          for (const doc of list(model)) {
            if (!same(doc.id, id)) continue;
            matched += 1;
            for (const [k, v] of Object.entries(set)) doc[k] = oid(v) as never;
            modified += 1;
            onWrite();
          }
        }
        return { ok: 1, n: matched, nModified: modified };
      }

      throw new Error(
        `FakePrisma.$runCommandRaw: not implemented for { ${Object.keys(command ?? {}).join(", ")} }. ` +
          `Implement it here rather than letting a test pass over a command that did not run.`,
      );
    };

    return new Proxy({} as Prisma.TransactionClient, {
      get: (_t, prop) => {
        if (typeof prop !== "string" || prop === "then") return undefined;
        if (prop === "$runCommandRaw") return runCommandRaw;
        if (!delegates.has(prop)) delegates.set(prop, delegate(prop));
        return delegates.get(prop);
      },
    });
  }
}
