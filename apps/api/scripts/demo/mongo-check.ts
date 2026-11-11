/**
 * The demo talks only to its own MongoDB. `ensureReplicaSet` reuses whatever answers on the demo
 * port, so before the demo writes anything it asks that server which data folder it serves and
 * refuses if it is not the demo's own. A stray server on the port (another project, another copy of
 * this demo) is reported with its folder, never written to.
 */
import path from "path";
import { MongoClient } from "mongodb";
import { DEMO_MONGO_PORT, demoMongoDbPath } from "./env";

const norm = (p: string) => path.resolve(p).replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();

export async function assertDemoMongod(log: (m: string) => void = () => {}): Promise<void> {
  const client = new MongoClient(`mongodb://127.0.0.1:${DEMO_MONGO_PORT}/?directConnection=true`, { serverSelectionTimeoutMS: 5000 });
  try {
    await client.connect();
    const opts = (await client.db("admin").command({ getCmdLineOpts: 1 })) as { parsed?: { storage?: { dbPath?: string }; net?: { port?: number } } };
    const served = opts.parsed?.storage?.dbPath;
    const expected = demoMongoDbPath();
    if (!served || norm(served) !== norm(expected)) {
      throw new Error(
        `The MongoDB on 127.0.0.1:${DEMO_MONGO_PORT} serves "${served ?? "an unknown folder"}", not the demo's "${expected}". ` +
          `Stop it, or run the demo on another port (set DEMO_MONGO_PORT), and try again. Nothing was written.`,
      );
    }
    log(`  database check: the server on 127.0.0.1:${DEMO_MONGO_PORT} serves ${served} (the demo's own folder)`);
    // A replica set that has just been started reports PRIMARY a moment before it accepts writes
    // ("not primary" on the first drop). Wait until it says it is writable.
    for (let i = 0; i < 60; i++) {
      const hello = (await client.db("admin").command({ hello: 1 })) as { isWritablePrimary?: boolean };
      if (hello.isWritablePrimary) return;
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(`The MongoDB on 127.0.0.1:${DEMO_MONGO_PORT} did not become writable within 30 seconds.`);
  } finally {
    await client.close().catch(() => {});
  }
}
