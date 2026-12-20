/*
 * Data import, step 3, first stage: a private copy of the source on this computer.
 *
 * The source is read only through counts/read-only.ts, which cannot send a write. This file writes, and
 * only to a database whose address is on this computer and whose name starts with `import_stage_`.
 * Every row is read back and compared with what the source sent, so a copy that lost or changed one
 * does not pass.
 */
import { createHash, randomUUID } from "crypto";
import { BSON, MongoClient, type Db, type Document } from "mongodb";
import { CannotStart, ReadOnlySource, errorName } from "../counts/read-only";

export const MARKER = "data_import_marker";
const STAGE_NAME = /^import_stage_\w+$/;
const HERE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
/** Values as they are stored: a whole number kept as a double stays a double. */
const EXACT = { promoteValues: false, promoteLongs: false, bsonRegExp: true } as const;
const BATCH = 1000;

export interface Marker {
  runId: string;
  status: "staging" | "staged" | "preparing" | "prepared";
  /** Collection -> rows and hash of the rows, as the source sent them. */
  source: Record<string, { rows: number; hash: string }>;
  /** Set when the prepare stage has ended: the server's own hash of each collection. */
  prepared?: Record<string, string>;
  /** The prepare steps that have passed. */
  steps: string[];
}

/** Refuses any address that is not a staging copy on this computer. Never repeats the address. */
export function stageName(uri: string | undefined): string {
  if (!uri) throw new CannotStart("IMPORT_STAGE_MONGO_URI is not set");
  const [, login, hosts, name] =
    /^mongodb:\/\/(?:([^@/]*)@)?([^/?]+)\/([^?]*)/.exec(uri) ?? ([] as string[]);
  // It is handed to the prepare scripts, one of them on its command line, so it holds no password.
  if (!hosts || login !== undefined)
    throw new CannotStart("the staging address must be a plain mongodb:// address without a login");
  if (!hosts.split(",").every((h) => HERE.test(h)))
    throw new CannotStart("the staging copy must be on this computer");
  if (!STAGE_NAME.test(name))
    throw new CannotStart("the staging database's name must start with import_stage_");
  return name;
}

/** A forwarded port looks local in the address; the server's own list of its members does not. */
export function assertHere(hello: Document): void {
  const members = [hello.me, hello.hosts, hello.passives, hello.arbiters].flat().filter(Boolean);
  if (!members.length || !members.every((h) => HERE.test(String(h))))
    throw new CannotStart("the staging server says that it is on another computer");
}

export class Stage {
  private constructor(
    private readonly client: MongoClient,
    readonly db: Db,
    readonly uri: string,
  ) {}

  static async open(uri: string | undefined): Promise<Stage> {
    const name = stageName(uri);
    const client = new MongoClient(uri!, { serverSelectionTimeoutMS: 10_000 });
    try {
      await client.connect();
      const hello = await client.db(name).command({ hello: 1 });
      if (!hello.setName)
        throw new CannotStart("the staging server must be a replica set: the scripts need it");
      assertHere(hello);
    } catch (error) {
      await client.close().catch(() => undefined);
      if (error instanceof CannotStart) throw error;
      throw new CannotStart(`the staging copy could not be reached (${errorName(error)})`);
    }
    return new Stage(client, client.db(name), uri!);
  }
  close = () => this.client.close();

  async marker(): Promise<Marker | null> {
    const found = await this.db.collection(MARKER).findOne({});
    return found as unknown as Marker | null;
  }
  async mark(change: Partial<Marker>): Promise<void> {
    await this.db.collection(MARKER).updateOne({}, { $set: change }, { upsert: true });
  }
  async collections(): Promise<string[]> {
    const all = await this.db.listCollections({}, { nameOnly: true }).toArray();
    return all.map((c) => c.name).filter((n) => n !== MARKER && !n.startsWith("system."));
  }
  /** The server's own hash of every collection's rows. */
  async hashes(): Promise<Record<string, string>> {
    const { [MARKER]: _marker, ...rest } = (await this.db.command({ dbHash: 1 })).collections;
    return rest as Record<string, string>;
  }
}

async function* batches(rows: AsyncIterable<Document>): AsyncGenerator<Document[]> {
  let batch: Document[] = [];
  for await (const row of rows) {
    batch.push(row);
    if (batch.length < BATCH) continue;
    yield batch;
    batch = [];
  }
  if (batch.length) yield batch;
}

export async function copySource(
  sourceUri: string | undefined,
  stageUri: string | undefined,
  progress: (line: string) => void,
  timeLimitMs: number,
): Promise<Marker> {
  if (!sourceUri) throw new CannotStart("IMPORT_SOURCE_MONGO_URI is not set");
  const name = stageName(stageUri);
  const source = await ReadOnlySource.open(sourceUri, { timeLimitMs });
  let stage: Stage | undefined;
  try {
    if (source.hostKind === "this computer" && source.database === name)
      throw new CannotStart("the source and the staging copy have the same name on this computer");
    stage = await Stage.open(stageUri);
    const old = await stage.marker();
    const there = await stage.collections();
    if (there.length && !old)
      throw new CannotStart("the staging database is not empty and this import did not make it");
    if (old && old.status !== "staging")
      throw new CannotStart("the staging copy is already made; drop it to make it again");
    // A copy that was cut off is made again from nothing.
    if (old) await stage.db.dropDatabase();
    const marker: Marker = { runId: randomUUID(), status: "staging", source: {}, steps: [] };
    await stage.mark(marker);

    const list: string[] = [];
    for await (const c of source.rows({ listCollections: 1 })) {
      if (c.name.startsWith("system.")) continue;
      if (c.type !== "collection" || c.name === MARKER)
        throw new CannotStart("the source holds something that is not a collection of rows");
      list.push(c.name);
    }
    if (!list.length) throw new CannotStart("the source holds no collections");
    for (const collection of list.sort()) {
      progress(`copying ${collection}`);
      marker.source[collection] = await copyCollection(source, stage.db, collection);
    }
    await stage.mark({ source: marker.source, status: "staged" });
    return { ...marker, status: "staged" };
  } finally {
    await source.close();
    await stage?.close();
  }
}

async function copyCollection(source: ReadOnlySource, db: Db, collection: string) {
  await db.createCollection(collection);
  const sent = createHash("sha256");
  let rows = 0;
  const command = { find: collection, sort: { _id: 1 }, batchSize: BATCH };
  for await (const batch of batches(source.rows(command, EXACT))) {
    for (const row of batch) sent.update(BSON.serialize(row));
    rows += batch.length;
    const { insertedCount } = await db.collection(collection).insertMany(batch);
    if (insertedCount !== batch.length) throw new Error(`${collection}: a batch was not copied`);
  }
  const stored = createHash("sha256");
  let back = 0;
  for await (const row of db.collection(collection).find({}, { sort: { _id: 1 }, ...EXACT })) {
    stored.update(BSON.serialize(row));
    back += 1;
  }
  const hash = sent.digest("hex");
  if (back !== rows || stored.digest("hex") !== hash)
    throw new Error(`${collection}: the copy is not the same as the source`);
  // The prepare scripts look rows up the way the application does, and one reads its own index back.
  for await (const index of source.rows({ listIndexes: collection })) {
    const { v: _v, ns: _ns, ...spec } = index;
    if (spec.name !== "_id_") await db.command({ createIndexes: collection, indexes: [spec] });
  }
  return { rows, hash };
}
