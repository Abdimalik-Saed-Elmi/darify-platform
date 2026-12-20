/*
 * Data import, step 2: asks the source database every count of the plan, one query at a time.
 *
 * Every count starts as "could not run" and only an answer from the server changes that, so a count
 * that was skipped, stopped or forgotten can never read as zero.
 */
import type { Document } from "mongodb";
import { KINDS, countsOf, FIELD_NAMES, type Count, type Job, type Plan } from "./plan";
import { CannotStart, ReadOnlySource, errorName, type ReadOptions } from "./read-only";

/** "NO COLLECTION": not asked, because the source has no such collection. It is not a zero. */
export type Status = "OK" | "NEEDS A DECISION" | "COULD NOT RUN" | "NO COLLECTION";

export interface Result extends Count {
  status: Status;
  /** Null when there is no answer: never zero. */
  found: number | null;
  /** Names that the schemas hold too, and how many rows have each. */
  names?: Record<string, number>;
  /** How many more names there are. One may itself be data, such as a person's name. */
  namesNotShown?: number;
  /** Why it could not run. */
  why?: string;
  /** For a value that must be unique: does the source database already enforce it? */
  sourceHasIndex?: boolean;
}

export interface Report {
  verdict: Status;
  exitCode: 0 | 1 | 2;
  startedAt: string;
  seconds: number;
  database: string;
  hostKind: string;
  /** The newest protocol the server speaks; tells its version. */
  protocol: number;
  readsFrom: string;
  login: string;
  schemaSha: string;
  /** Rows read, per collection; null when its pass did not finish or it is not there. */
  rowsRead: Record<string, number | null>;
  /** Collections the import copies that the source does not have. */
  notThere: string[];
  results: Result[];
  leftOut: Plan["leftOut"];
}

export interface RunOptions extends ReadOptions {
  uri: string;
  schemaSha: string;
  progress?: (line: string) => void;
  /** Called with the `_id` of each row behind a count that is not zero. */
  onId?: (count: Count, id: string) => void;
  /** Called with each unknown name that is not in the report. It may be personal data. */
  onHiddenName?: (count: Count, name: string, rows: number) => void;
}

/** After one of these nothing else will answer, so the rest is not tried one by one. */
const NO_CONNECTION = /Network|ServerSelection|Topology|PoolCleared|NotConnected|NoAnswerInTime/;

export function exitCodeOf(results: readonly Result[]): 0 | 1 | 2 {
  if (results.some((r) => r.status === "COULD NOT RUN")) return 2;
  return results.some((r) => r.status === "NEEDS A DECISION") ? 1 : 0;
}
export const VERDICTS: Record<0 | 1 | 2, Status> = {
  0: "OK",
  1: "NEEDS A DECISION",
  2: "COULD NOT RUN",
};

export async function runCounts(plan: Plan, options: RunOptions): Promise<Report> {
  const started = Date.now();
  const source = await ReadOnlySource.open(options.uri, options);
  try {
    return await run(source, plan, options, started);
  } finally {
    await source.close();
  }
}

async function run(
  source: ReadOnlySource,
  plan: Plan,
  options: RunOptions,
  started: number,
): Promise<Report> {
  const progress = options.progress ?? (() => undefined);
  const results = new Map<string, Result>();
  for (const count of plan.counts) {
    if (results.has(count.id)) throw new Error(`${count.id} is planned twice`);
    results.set(count.id, { ...count, status: "COULD NOT RUN", found: null, why: "not reached" });
  }
  const answer = (count: Count, found: unknown, more: Partial<Result> = {}) => {
    if (typeof found !== "number" || !Number.isInteger(found) || found < 0)
      throw new Error("the server's answer is not a count");
    const decided = "forTheRecord" in KINDS[count.kind];
    results.set(count.id, {
      ...count,
      status: found === 0 || decided ? "OK" : "NEEDS A DECISION",
      found,
      ...more,
    });
  };

  // ---- is this the right database at all? ---------------------------------------------------------
  const there = new Map<string, string>();
  let hello: Document;
  try {
    hello = await source.one({ hello: 1 });
    for await (const c of source.rows({ listCollections: 1, nameOnly: true }))
      there.set(c.name, c.type ?? "collection");
  } catch (error) {
    throw new CannotStart(`the list of collections could not be read (${errorName(error)})`);
  }
  if (!there.size)
    throw new CannotStart("the database holds no collections: check the database name");
  const aggregate = (collection: string, pipeline: Document[]) => ({
    aggregate: collection,
    pipeline,
    cursor: {},
    allowDiskUse: true,
  });
  for (const collection of ["Company", "User"]) {
    let rows = 0;
    try {
      for await (const _row of source.rows(
        aggregate(collection, [{ $limit: 1 }, { $project: { _id: 1 } }]),
      ))
        rows += 1;
    } catch (error) {
      throw new CannotStart(`the collection ${collection} could not be read (${errorName(error)})`);
    }
    if (!rows)
      throw new CannotStart(
        `the collection ${collection} is empty or not there: this is not the application's database`,
      );
  }

  // ---- the counts ---------------------------------------------------------------------------------
  const rowsRead: Report["rowsRead"] = {};
  let stopped = "";
  const all = async (collection: string, pipeline: Document[]): Promise<Document[]> => {
    const rows: Document[] = [];
    for await (const row of source.rows(aggregate(collection, pipeline))) rows.push(row);
    return rows;
  };
  const listIds = async (count: Count, collection: string, pipeline: Document[]) => {
    if (!options.onId || !results.get(count.id)!.found) return;
    for await (const row of source.rows(aggregate(collection, pipeline)))
      // An _id that is no ObjectId could be anything, a name included.
      options.onId(
        count,
        row._id?._bsontype === "ObjectId" ? row._id.toHexString() : "(not an ObjectId)",
      );
  };
  const indexes = new Map<string, string[]>();
  const uniqueInSource = async (collection: string, key: string[]): Promise<boolean> => {
    if (!there.has(collection)) return false;
    if (!indexes.has(collection)) {
      const found: string[] = [];
      for await (const index of source.rows({ listIndexes: collection }))
        if (index.unique && !index.partialFilterExpression)
          found.push(Object.keys(index.key).sort().join());
      indexes.set(collection, found);
    }
    return indexes.get(collection)!.includes([...key].sort().join());
  };

  /** Sorts unknown names into those to show and those only to count. */
  const nameSorter = (count: Count, safe: ReadonlySet<string>) => {
    const sorted = { names: {} as Record<string, number>, namesNotShown: 0 };
    const add = (name: string, rows: number) => {
      if (safe.has(name)) sorted.names[name] = rows;
      else {
        sorted.namesNotShown += 1;
        options.onHiddenName?.(count, name, rows);
      }
    };
    return { sorted, add };
  };

  const ask = async (job: Job): Promise<void> => {
    if (job.do === "scan") {
      rowsRead[job.collection] = null;
      const sums = Object.fromEntries(
        job.checks.map(({ bad }, i) => [`c${i}`, { $sum: { $cond: [bad, 1, 0] } }]),
      );
      const [row] = await all(job.collection, [
        { $group: { _id: null, rows: { $sum: 1 }, ...sums } },
      ]);
      rowsRead[job.collection] = row?.rows ?? 0;
      job.checks.forEach(({ count }, i) => answer(count, row ? row[`c${i}`] : 0));
      for (const { count, bad } of job.checks)
        await listIds(count, job.collection, [
          { $match: { $expr: bad } },
          { $project: { _id: 1 } },
        ]);
    } else if (job.do === "query") {
      const [row] = await all(job.collection, job.pipeline);
      const index = job.key && { sourceHasIndex: await uniqueInSource(job.collection, job.key) };
      answer(job.count, row?.n ?? 0, index);
      await listIds(job.count, job.collection, job.rows);
    } else if (job.do === "sibling") {
      const inUse = new Map<unknown, number>();
      for (const { _id, n } of await all(job.collection, job.values)) inUse.set(_id, n);
      const unknown = [...inUse].filter(([value]) => !job.known.includes(value as string));
      answer(
        job.unknown.count,
        unknown.reduce((sum, [, n]) => sum + n, 0),
      );
      await listIds(job.unknown.count, job.collection, job.unknown.rows);
      for (const { value, count, rows } of job.never) {
        answer(count, inUse.get(value) ?? 0);
        await listIds(count, job.collection, rows);
      }
      for (const { value, count, pipeline, rows } of job.missing) {
        // No row holds this value, which the first query proved.
        const [row] = inUse.has(value) ? await all(job.collection, pipeline) : [];
        answer(count, row?.n ?? 0);
        await listIds(count, job.collection, rows);
      }
    } else if (job.do === "fields") {
      const { sorted, add } = nameSorter(job.count, plan.schemaNames.fields);
      const unknown = aggregate(job.collection, [
        { $project: { names: FIELD_NAMES } },
        { $unwind: "$names" },
        { $group: { _id: "$names", n: { $sum: 1 } } },
        { $match: { _id: { $nin: job.known } } },
      ]);
      for await (const { _id, n } of source.rows(unknown)) add(_id, n);
      answer(job.count, Object.keys(sorted.names).length + sorted.namesNotShown, sorted);
      await listIds(job.count, job.collection, job.rows);
    } else if (job.do === "missing") {
      const gone = job.collections.filter((c) => !there.has(c));
      answer(job.count, gone.length, { names: Object.fromEntries(gone.map((c) => [c, 0])) });
    } else {
      const strange = [...there].filter(
        ([name, type]) =>
          !name.startsWith("system.") && (type !== "collection" || !job.known.includes(name)),
      );
      const { sorted, add } = nameSorter(job.count, plan.schemaNames.collections);
      for (const [name] of strange) add(name, 0);
      answer(job.count, strange.length, sorted);
    }
  };

  const copied = new Set(plan.collections);
  for (const [i, job] of plan.jobs.entries()) {
    if ("collection" in job && copied.has(job.collection) && !there.has(job.collection)) {
      if (job.do === "scan") rowsRead[job.collection] = null;
      for (const count of countsOf(job))
        results.set(count.id, { ...count, status: "NO COLLECTION", found: null });
      continue;
    }
    if (job.do === "scan")
      progress(`reading ${job.collection} (${i + 1} of ${plan.jobs.length} steps)`);
    else if (i % 50 === 0) progress(`step ${i + 1} of ${plan.jobs.length}`);
    let why = stopped;
    if (!why)
      try {
        await ask(job);
        continue;
      } catch (error) {
        why = errorName(error);
        if (NO_CONNECTION.test(why) || NO_CONNECTION.test((error as Error).name ?? ""))
          stopped = why;
      }
    // Whatever of this job did answer before the fault is not trusted either.
    for (const count of countsOf(job))
      results.set(count.id, { ...count, status: "COULD NOT RUN", found: null, why });
  }

  const list = [...results.values()];
  const exitCode = exitCodeOf(list);
  return {
    verdict: VERDICTS[exitCode],
    exitCode,
    startedAt: new Date(started).toISOString(),
    seconds: Math.round((Date.now() - started) / 1000),
    database: source.database,
    hostKind: source.hostKind,
    protocol: hello.maxWireVersion,
    readsFrom: hello.secondary
      ? "a copy (secondary)"
      : hello.setName
        ? "the main server"
        : "a single server",
    login: await loginOf(source),
    schemaSha: options.schemaSha,
    rowsRead,
    notThere: plan.collections.filter((c) => !there.has(c)),
    results: list,
    leftOut: plan.leftOut,
  };
}

const WRITES =
  /^(insert|update|remove|createCollection|createIndex|drop|dropCollection|dropDatabase|anyAction)$/;
async function loginOf(source: ReadOnlySource): Promise<string> {
  try {
    const { authInfo } = await source.one({ connectionStatus: 1, showPrivileges: true });
    if (!authInfo.authenticatedUsers.length) return "no login is needed on this server";
    const actions: string[] = authInfo.authenticatedUserPrivileges.flatMap(
      (p: { actions: string[]; resource: { db?: string; collection?: string } }) =>
        // Any login may write to its own session bookkeeping.
        p.resource.collection?.startsWith("system.") ||
        ["local", "config"].includes(p.resource.db ?? "")
          ? []
          : p.actions,
    );
    return actions.some((a) => WRITES.test(a))
      ? "this login could also write; this command cannot, but a read-only login is safer"
      : "this login can only read";
  } catch (error) {
    return `not known (${errorName(error)})`;
  }
}
