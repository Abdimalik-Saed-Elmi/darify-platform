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
 * startsWith, endsWith (+ mode), has, hasSome; AND / OR / NOT.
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

function matchScalar(value: unknown, cond: unknown, key: string, doc: Doc, model: string, resolve?: Resolver): boolean {
  if (!isOps(cond)) return Array.isArray(value) && !Array.isArray(cond) ? false : same(value, cond);
  return Object.entries(cond).every(([op, arg]) => {
    if (arg === undefined) return true;
    switch (op) {
      case "equals":
        return same(value, arg);
      case "in":
        return (arg as unknown[]).some((a) => same(value, a));
      case "notIn":
        return !(arg as unknown[]).some((a) => same(value, a));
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
    const row = { ...this.schemaDefaults(model), ...(this.defaults[model] ?? {}), id: this.nextId(), createdAt: this.now(), ...doc };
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
    return new Proxy({} as Prisma.TransactionClient, {
      get: (_t, prop) => {
        if (typeof prop !== "string" || prop === "then") return undefined;
        if (!delegates.has(prop)) delegates.set(prop, delegate(prop));
        return delegates.get(prop);
      },
    });
  }
}
