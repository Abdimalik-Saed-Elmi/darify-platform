/*
 * Data import, step 2: the only door to the source database, and it opens for reading only.
 *
 * Nothing else in this folder holds a database client. A command goes out only when its name is on
 * READ_COMMANDS, every aggregation stage in it is on READ_STAGES, and it holds no operator that runs
 * JavaScript. Anything else throws WriteRefused before it is sent. The lists say what is allowed, so a
 * command nobody thought of is refused too.
 */
import {
  MongoClient,
  ReadPreference,
  type BSONSerializeOptions,
  type Db,
  type Document,
} from "mongodb";

export const READ_COMMANDS: readonly string[] = [
  "aggregate",
  "connectionStatus",
  "count",
  "distinct",
  "find",
  "hello",
  "listCollections",
  "listIndexes",
];
const READ_STAGES: readonly string[] = [
  "$addFields",
  "$count",
  "$group",
  "$limit",
  "$lookup",
  "$match",
  "$project",
  "$sort",
  "$unwind",
];
const RUNS_JAVASCRIPT: readonly string[] = ["$where", "$function", "$accumulator"];

export class WriteRefused extends Error {
  constructor(what: string) {
    super(`refused before it was sent: ${what} is not on the list of read commands`);
    this.name = "WriteRefused";
  }
}

/** The server did not answer even after its own time limit: the connection is dead. */
export class NoAnswerInTime extends Error {
  constructor() {
    super("no answer within the time limit");
    this.name = "NoAnswerInTime";
  }
}

async function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new NoAnswerInTime()), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}
/** Closing is a courtesy: on a dead connection it is not waited for. */
const CLOSE_MS = 5000;

/** The run cannot begin. The message is ours, so it is safe to print. */
export class CannotStart extends Error {}

function checkPipeline(pipeline: unknown): void {
  if (!Array.isArray(pipeline)) throw new WriteRefused("an aggregate without a pipeline");
  for (const stage of pipeline)
    for (const name of Object.keys(stage))
      if (!READ_STAGES.includes(name)) throw new WriteRefused(`the stage ${name}`);
}

function checkInside(value: unknown): void {
  if (Array.isArray(value)) return value.forEach(checkInside);
  // Values such as an ObjectId or a Date hold no operators.
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) return;
  for (const [key, inner] of Object.entries(value)) {
    if (RUNS_JAVASCRIPT.includes(key)) throw new WriteRefused(key);
    // $lookup is the one allowed stage that can hold a pipeline of its own.
    if (key === "pipeline") checkPipeline(inner);
    checkInside(inner);
  }
}

export function assertReadOnly(command: Document): void {
  const name = Object.keys(command)[0] ?? "(nothing)";
  if (!READ_COMMANDS.includes(name)) throw new WriteRefused(`the command ${name}`);
  if (name === "aggregate") checkPipeline(command.pipeline);
  checkInside(command);
}

/** What kind of place the server is. Never its name. */
function hostKind(uri: string, hosts: string[]): string {
  const srv = /^mongodb\+srv:\/\/(?:[^@/]*@)?([^/?]+)/.exec(uri)?.[1];
  const all = srv ? [srv] : hosts;
  const every = (pattern: RegExp) => all.every((h) => pattern.test(h));
  if (every(/^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?)$/)) return "this computer";
  if (every(/\.mongodb\.net$/)) return "MongoDB Atlas";
  if (every(/\.ondigitalocean\.com$/)) return "DigitalOcean";
  if (every(/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/)) return "a private network";
  return "another server";
}

export interface ReadOptions {
  /** The server stops a query that runs longer than this. */
  timeLimitMs: number;
  serverSelectionMs?: number;
  /** How much longer than `timeLimitMs` this side waits before it gives the connection up. */
  graceMs?: number;
  /** For tests: every command the driver really sends. */
  onSent?: (name: string, command: Document) => void;
}

export class ReadOnlySource {
  readonly database: string;
  readonly hostKind: string;
  readonly #client: MongoClient;
  readonly #db: Db;
  readonly #timeLimitMs: number;
  readonly #waitMs: number;

  private constructor(
    client: MongoClient,
    database: string,
    kind: string,
    timeLimitMs: number,
    waitMs: number,
  ) {
    this.#waitMs = waitMs;
    this.#client = client;
    this.#db = client.db(database);
    this.#timeLimitMs = timeLimitMs;
    this.database = database;
    this.hostKind = kind;
  }

  static async open(uri: string, options: ReadOptions): Promise<ReadOnlySource> {
    // Without a name the driver quietly uses "test", which would count nothing.
    const database = /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/.exec(uri)?.[1];
    if (!database)
      throw new CannotStart("the address is not a MongoDB address with a database name in it");
    const selectionMs = options.serverSelectionMs ?? 20_000;
    const waitMs = options.timeLimitMs + (options.graceMs ?? 30_000);
    let client: MongoClient;
    try {
      client = new MongoClient(uri, {
        appName: "import-counts",
        maxPoolSize: 1,
        retryWrites: false,
        // A copy of the data does the work where there is one, not the server customers are using.
        readPreference: ReadPreference.SECONDARY_PREFERRED,
        serverSelectionTimeoutMS: selectionMs,
        connectTimeoutMS: selectionMs,
        // The driver drops a silent connection; `within` ends the wait even if it does not.
        socketTimeoutMS: waitMs,
        monitorCommands: Boolean(options.onSent),
      });
    } catch {
      // The driver's own message can repeat the address.
      throw new CannotStart("the address is not a valid MongoDB address");
    }
    const { onSent } = options;
    if (onSent) client.on("commandStarted", (event) => onSent(event.commandName, event.command));
    const kind = hostKind(
      uri,
      client.options.hosts.map((h) => h.host ?? ""),
    );
    const source = new ReadOnlySource(
      client,
      decodeURIComponent(database),
      kind,
      options.timeLimitMs,
      waitMs,
    );
    try {
      await within(selectionMs * 3, client.connect());
    } catch (error) {
      await source.close();
      throw new CannotStart(`the database could not be reached (${errorName(error)})`);
    }
    return source;
  }

  #checked(command: Document): Document {
    assertReadOnly(command);
    return { ...command, maxTimeMS: this.#timeLimitMs };
  }

  /** For a command that answers with one document. */
  async one(command: Document): Promise<Document> {
    const sent = this.#db.command(this.#checked(command), {
      readPreference: ReadPreference.SECONDARY_PREFERRED,
    });
    return within(this.#waitMs, sent);
  }

  /** For a command that answers with rows: a page at a time, never all of them in memory. */
  async *rows(command: Document, values: BSONSerializeOptions = {}): AsyncGenerator<Document> {
    const cursor = this.#db.runCursorCommand(this.#checked(command), {
      ...values,
      readPreference: ReadPreference.SECONDARY_PREFERRED,
    });
    try {
      for (;;) {
        const row = await within(this.#waitMs, cursor.next());
        if (row === null) return;
        yield row;
      }
    } finally {
      await within(CLOSE_MS, cursor.close()).catch(() => undefined);
    }
  }

  async close(): Promise<void> {
    await within(CLOSE_MS, this.#client.close(true)).catch(() => undefined);
  }
}

/** An error's kind. Never its message: that can hold the address, or a value from a row. */
export function errorName(error: unknown): string {
  const { codeName, name } = error as { codeName?: unknown; name?: unknown };
  const safe = [codeName, name].find((n) => typeof n === "string" && /^\w{1,60}$/.test(n));
  return (safe as string | undefined) ?? "unknown error";
}
