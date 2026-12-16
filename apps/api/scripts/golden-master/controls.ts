/**
 * Golden-master harness: the determinism controls. Each is applied IN THE HARNESS PROCESS only;
 * no product code is changed. Every control is listed in docs/plans/PHASE-0-harness-proof.md.
 *
 *  C1  TZ=UTC for the process (production runs in UTC; date-fns and getFullYear use it).
 *  C2  Frozen JS clock: `new Date()` / `Date.now()` / `Date()` return FROZEN_NOW. Dates built
 *      from arguments are untouched.
 *  C3  Seeded randomness: Math.random, crypto.randomInt and crypto.randomUUID each get their own
 *      seeded stream (so an extra call to one never shifts the others).
 *  C4  Engine-side defaults. Prisma's query engine (Rust) fills `@default(auto())` ids,
 *      `@default(now())` and `@updatedAt` itself, from the REAL clock and a random ObjectId
 *      counter, out of reach of C2/C3. A Prisma query extension on the harness client fills them
 *      in first, exactly as the engine would under a frozen clock:
 *        - ids: deterministic ObjectIds, strictly increasing in creation order (as real ones are);
 *        - `createdAt` and every `@updatedAt` field: an audit clock that starts at FROZEN_NOW and
 *          moves forward 1 ms per stamp, so creation order is preserved for the many queries that
 *          order or break ties on createdAt (deposit settlement FIFO, stock FIFO, schedules);
 *        - every other `@default(now())` field (invoiceDate, soldAt, usedAt, …): FROZEN_NOW,
 *          the same instant `new Date()` returns to the app.
 *      A value the code supplies itself is never replaced.
 *  C3b crypto.randomBytes is seeded ONLY inside withSeededRandomBytes() (its own stream). It is
 *      never replaced for the whole process: the mongodb driver draws session ids from it, and
 *      replayed session ids on the shared harness mongod could make the server treat a new write as
 *      a retry of an old one. Used for the WaafiPay settings save (webhook secret, cipher IVs).
 *  C5  No network. axios (every instance) and fetch are answered in-process: a WaafiPay API call
 *      gets the reply the scenario scripted for its serviceName, in order; any other outbound call
 *      is refused, recorded, and fails the run. The provider is simulated; nothing leaves the host.
 *
 * The leak check in run.ts proves C2–C4 hold: after the run no stored Date or ObjectId timestamp
 * may fall inside the real wall-clock window of the run.
 */
import crypto from "crypto";
import { Prisma, PrismaClient } from "@prisma/client";

export const FROZEN_NOW_ISO = "2025-03-18T09:00:00.000Z";
export const SEEDS = { mathRandom: 0x5eed0001, randomInt: 0x5eed0002, randomUUID: 0x5eed0003, randomBytes: 0x5eed0004 } as const;

/** Real clock, captured before the freeze (used only for the leak check and timings). */
export const realNow: () => number = Date.now.bind(Date);
export const RealDate = Date;

// ------------------------------------------------------------------ C1 + C2

export function installClock(iso = FROZEN_NOW_ISO): number {
  process.env.TZ = "UTC";
  const fixed = RealDate.parse(iso);
  if (Number.isNaN(fixed)) throw new Error(`bad frozen time ${iso}`);
  function FrozenDate(this: unknown, ...args: unknown[]) {
    if (!new.target) return new RealDate(fixed).toString();
    return args.length === 0 ? new RealDate(fixed) : new (RealDate as unknown as new (...a: unknown[]) => Date)(...args);
  }
  FrozenDate.prototype = RealDate.prototype;
  Object.defineProperties(FrozenDate, {
    now: { value: () => fixed, writable: true, configurable: true },
    parse: { value: RealDate.parse, writable: true, configurable: true },
    UTC: { value: RealDate.UTC, writable: true, configurable: true },
  });
  (globalThis as { Date: unknown }).Date = FrozenDate;
  if (new Date().toISOString() !== new RealDate(fixed).toISOString()) throw new Error("clock freeze failed");
  return fixed;
}

// ------------------------------------------------------------------------- C3

/** mulberry32: small, fast, good enough for test determinism. */
export type Stream = (() => number) & { getState: () => number; setState: (s: number) => void };

export function prng(seed: number): Stream {
  let a = seed >>> 0;
  const next = (() => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as Stream;
  next.getState = () => a;
  next.setState = (st: number) => {
    a = st >>> 0;
  };
  return next;
}

/** The three seeded streams, by name (callers listed in the proof document). */
export const streams: Record<string, Stream> = {};

export function installRandomness(): void {
  streams.mathRandom = prng(SEEDS.mathRandom);
  Math.random = streams.mathRandom;

  const nextInt = (streams.randomInt = prng(SEEDS.randomInt));
  const seededRandomInt = (a: number, b?: number | ((e: Error | null, n: number) => void), cb?: (e: Error | null, n: number) => void) => {
    let min = 0;
    let max = a;
    let callback = cb;
    if (typeof b === "number") {
      min = a;
      max = b;
    } else if (typeof b === "function") {
      callback = b;
    }
    const n = min + Math.floor(nextInt() * (max - min));
    if (callback) {
      process.nextTick(() => callback!(null, n));
      return undefined;
    }
    return n;
  };
  const nextUuid = (streams.randomUUID = prng(SEEDS.randomUUID));
  const seededRandomUUID = () => {
    const hex = Array.from({ length: 32 }, () => Math.floor(nextUuid() * 16).toString(16));
    hex[12] = "4";
    hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
    const h = hex.join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  };
  // TypeScript compiles `import { randomInt } from "crypto"` to a property read at call time,
  // so replacing the module's export reaches every caller.
  (crypto as unknown as Record<string, unknown>).randomInt = seededRandomInt;
  (crypto as unknown as Record<string, unknown>).randomUUID = seededRandomUUID;
  if ((require("crypto") as typeof crypto).randomInt !== (seededRandomInt as unknown)) {
    throw new Error("could not replace crypto.randomInt");
  }
  streams.randomBytes = prng(SEEDS.randomBytes);
}

/** C3b: crypto.randomBytes from its own seeded stream, for the duration of `work` only. */
export async function withSeededRandomBytes<T>(work: () => Promise<T>): Promise<T> {
  const real = crypto.randomBytes;
  const next = streams.randomBytes;
  if (!next) throw new Error("installRandomness() first");
  const seeded = (size: number, cb?: (e: Error | null, b: Buffer) => void) => {
    const buf = Buffer.alloc(size);
    for (let i = 0; i < size; i++) buf[i] = Math.floor(next() * 256);
    if (cb) {
      process.nextTick(() => cb(null, buf));
      return undefined;
    }
    return buf;
  };
  (crypto as unknown as Record<string, unknown>).randomBytes = seeded;
  try {
    return await work();
  } finally {
    (crypto as unknown as Record<string, unknown>).randomBytes = real;
  }
}

// ------------------------------------------------------------------------- C5

const WAAFI_HOSTS = new Set(["sandbox.waafipay.com", "api.waafipay.net"]);

export type ProviderCall = { url: string; serviceName: string; request: unknown; reply: unknown };
export type NetworkGuard = {
  /** Script the provider's reply to the next call with this serviceName (FIFO per serviceName). */
  expect: (serviceName: string, reply: (request: Record<string, unknown>) => unknown) => void;
  /** Calls the simulated provider answered, in order (what the app sent and what it got). */
  served: ProviderCall[];
  /** Outbound calls that were refused (any entry fails the run). */
  refused: string[];
  /** Scripted replies not used (any entry fails the run). */
  unused: () => string[];
};

export function installNetworkGuard(): NetworkGuard {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const axios = require("axios") as {
    defaults: { adapter?: unknown };
    create: (...a: unknown[]) => { defaults: { adapter?: unknown } };
  };
  const queue: Array<{ serviceName: string; reply: (request: Record<string, unknown>) => unknown }> = [];
  const served: ProviderCall[] = [];
  const refused: string[] = [];
  const adapter = async (config: { url?: string; baseURL?: string; method?: string; data?: unknown }) => {
    const url = `${config.baseURL && !/^https?:/.test(config.url ?? "") ? config.baseURL : ""}${config.url ?? ""}`;
    let host = "";
    try {
      host = new URL(url).host;
    } catch {
      host = "";
    }
    const request = (typeof config.data === "string" ? JSON.parse(config.data) : config.data) as Record<string, unknown> | undefined;
    const serviceName = typeof request?.serviceName === "string" ? request.serviceName : "";
    const i = WAAFI_HOSTS.has(host) ? queue.findIndex((q) => q.serviceName === serviceName) : -1;
    if (i < 0) {
      refused.push(`${(config.method ?? "get").toUpperCase()} ${url}${serviceName ? ` (${serviceName})` : ""}`);
      throw new Error(`golden-master: outbound network call refused: ${url}`);
    }
    const [q] = queue.splice(i, 1);
    const reply = q.reply(request ?? {});
    served.push({ url, serviceName, request, reply });
    return { data: JSON.parse(JSON.stringify(reply)), status: 200, statusText: "OK", headers: {}, config, request: {} };
  };
  axios.defaults.adapter = adapter;
  const create = axios.create.bind(axios);
  axios.create = (...a: unknown[]) => {
    const instance = create(...a);
    instance.defaults.adapter = adapter;
    return instance;
  };
  (globalThis as { fetch?: unknown }).fetch = async (input: unknown) => {
    refused.push(`fetch ${String((input as { url?: string })?.url ?? input)}`);
    throw new Error("golden-master: outbound network call refused (fetch)");
  };
  return {
    expect: (serviceName, reply) => {
      queue.push({ serviceName, reply });
    },
    served,
    refused,
    unused: () => queue.map((q) => q.serviceName),
  };
}

// ------------------------------------------------------------------------- C4

type Field = Prisma.DMMF.Field;
export type ModelInfo = {
  name: string;
  idField: string | null;
  nowFields: string[];
  auditFields: string[];
  relations: Map<string, string>; // relation field -> related model
};

export type IdRegistry = Map<string, string>; // ObjectId hex -> model name

/**
 * The engine's defaults per model, read from a client's DMMF. The MongoDB client is the default; the
 * PostgreSQL arm (#159) passes its own client's models, whose ids are `@default(cuid())` - which the
 * engine would also draw itself, outside C2/C3 - so `cuid` is an engine-chosen id there as `auto` is here.
 */
export function buildModelInfo(
  dmmfModels: ReadonlyArray<{ name: string; fields: readonly unknown[] }> = Prisma.dmmf.datamodel.models,
  engineIdDefaults: ReadonlySet<string> = new Set(["auto"]),
): Map<string, ModelInfo> {
  const out = new Map<string, ModelInfo>();
  for (const m of dmmfModels) {
    const info: ModelInfo = { name: m.name, idField: null, nowFields: [], auditFields: [], relations: new Map() };
    for (const f of m.fields as Field[]) {
      const def = f.default as { name?: string } | undefined;
      if (f.isId && def && def.name && engineIdDefaults.has(def.name)) info.idField = f.name;
      if (f.isUpdatedAt || (f.name === "createdAt" && def && def.name === "now")) info.auditFields.push(f.name);
      else if (def && def.name === "now") info.nowFields.push(f.name);
      if (f.kind === "object") info.relations.set(f.name, f.type);
    }
    out.set(m.name, info);
  }
  return out;
}

export type EngineDefaults = {
  ids: IdRegistry;
  stats: { ids: number; audit: number; now: number };
  extend: (client: PrismaClient) => PrismaClient;
  getState: () => { idCounter: number; auditTick: number };
  setState: (st: { idCounter: number; auditTick: number }) => void;
  /**
   * Runs `work` (the GM_BEFORE_EXERCISE migration hook) with ids drawn from a separate range: same
   * counter scheme, timestamp prefix one second before the frozen instant. A step's backfill inserts
   * then never shift the ids the scenario creates afterwards. R1 masks ids as whole values, but some
   * outputs embed a raw id inside a string (the WaafiPay referenceId "INV-<id fragment>-..."), and a
   * shift there would be a harness artefact, not a behaviour change. Hook ids still sort before every
   * id the scenario creates, as a backfill's would in production.
   */
  withHookIds: <T>(work: () => Promise<T>) => Promise<T>;
  /**
   * Models whose ids always come from that same side range, hook or not. A --from-seed run sets it to
   * the models whose collection does not exist in the seed: collections the base code never wrote
   * (a Phase 0 step's new models, e.g. Person). Rows the candidate code adds there at runtime then do
   * not shift the ids of the collections the base code wrote either. Side-range ids stay strictly
   * increasing, so creation order within those collections is kept (hook rows first).
   */
  setSideRangeModels: (models: ReadonlySet<string>) => void;
};

export function engineDefaults(frozenMs: number, models: Map<string, ModelInfo> = buildModelInfo()): EngineDefaults {
  const ids: IdRegistry = new Map();
  const stats = { ids: 0, audit: 0, now: 0 };
  const tsHex = Math.floor(frozenMs / 1000).toString(16).padStart(8, "0");
  const hookTsHex = (Math.floor(frozenMs / 1000) - 1).toString(16).padStart(8, "0");
  let idCounter = 0;
  let auditTick = 0;
  let hookCounter = 0;
  let inHook = false;
  let sideRangeModels: ReadonlySet<string> = new Set();
  const nextId = (model: string) => {
    let id: string;
    if (inHook || sideRangeModels.has(model)) {
      hookCounter++;
      id = hookTsHex + hookCounter.toString(16).padStart(16, "0");
    } else {
      idCounter++;
      id = tsHex + idCounter.toString(16).padStart(16, "0");
    }
    ids.set(id, model);
    stats.ids++;
    return id;
  };
  const nextAudit = () => {
    stats.audit++;
    return new RealDate(frozenMs + auditTick++);
  };

  const asList = <T>(v: T | T[]): T[] => (Array.isArray(v) ? v : [v]);

  function fillCreate(model: string, data: Record<string, unknown> | undefined): void {
    if (!data || typeof data !== "object") return;
    const info = models.get(model);
    if (!info) return;
    if (info.idField && data[info.idField] === undefined) data[info.idField] = nextId(model);
    else if (info.idField && typeof data[info.idField] === "string") ids.set(data[info.idField] as string, model);
    const stamp = info.auditFields.length ? nextAudit() : null;
    for (const f of info.auditFields) if (data[f] === undefined) data[f] = stamp;
    for (const f of info.nowFields) {
      if (data[f] === undefined) {
        data[f] = new RealDate(frozenMs);
        stats.now++;
      }
    }
    nested(info, data);
  }

  function fillUpdate(model: string, data: Record<string, unknown> | undefined): void {
    if (!data || typeof data !== "object") return;
    const info = models.get(model);
    if (!info) return;
    const updatedAt = info.auditFields.filter((f) => f !== "createdAt");
    if (updatedAt.length) {
      const stamp = nextAudit();
      for (const f of updatedAt) if (data[f] === undefined) data[f] = stamp;
    }
    nested(info, data);
  }

  function nested(info: ModelInfo, data: Record<string, unknown>): void {
    for (const [field, related] of info.relations) {
      const ops = data[field] as Record<string, unknown> | undefined;
      if (!ops || typeof ops !== "object") continue;
      if (ops.create) for (const d of asList(ops.create)) fillCreate(related, d as Record<string, unknown>);
      if (ops.createMany) for (const d of asList((ops.createMany as { data: unknown }).data)) fillCreate(related, d as Record<string, unknown>);
      if (ops.connectOrCreate) for (const c of asList(ops.connectOrCreate)) fillCreate(related, (c as { create: Record<string, unknown> }).create);
      if (ops.upsert) {
        for (const u of asList(ops.upsert) as Array<{ create: Record<string, unknown>; update: Record<string, unknown> }>) {
          fillCreate(related, u.create);
          fillUpdate(related, u.update);
        }
      }
      if (ops.update) {
        for (const u of asList(ops.update) as Array<Record<string, unknown>>) {
          fillUpdate(related, ("data" in u && "where" in u ? u.data : u) as Record<string, unknown>);
        }
      }
      if (ops.updateMany) for (const u of asList(ops.updateMany) as Array<{ data: Record<string, unknown> }>) fillUpdate(related, u.data);
    }
  }

  const extend = (client: PrismaClient): PrismaClient =>
    client.$extends({
      name: "golden-master-engine-defaults",
      query: {
        $allModels: {
          async $allOperations({ model, operation, args, query }) {
            const a = args as Record<string, unknown>;
            switch (operation as string) { // string: the PostgreSQL client also has createManyAndReturn
              case "create":
                fillCreate(model, a.data as Record<string, unknown>);
                break;
              case "createMany":
              case "createManyAndReturn": // PostgreSQL only; the same rows, returned
                for (const d of asList(a.data)) fillCreate(model, d as Record<string, unknown>);
                break;
              case "upsert":
                fillCreate(model, a.create as Record<string, unknown>);
                fillUpdate(model, a.update as Record<string, unknown>);
                break;
              case "update":
              case "updateMany":
                fillUpdate(model, a.data as Record<string, unknown>);
                break;
              default:
                break;
            }
            return query(args);
          },
        },
      },
    }) as unknown as PrismaClient;

  return {
    ids,
    stats,
    extend,
    setSideRangeModels: (models) => {
      sideRangeModels = models;
    },
    withHookIds: async (work) => {
      inHook = true;
      try {
        return await work();
      } finally {
        inHook = false;
      }
    },
    getState: () => ({ idCounter, auditTick }),
    setState: (st) => {
      idCounter = st.idCounter;
      auditTick = st.auditTick;
    },
  };
}
