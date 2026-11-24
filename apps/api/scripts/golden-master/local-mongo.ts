/**
 * Golden-master harness: the local, disposable MongoDB replica set (ADR-013, ADR-035).
 *
 * The harness only ever talks to a mongod on 127.0.0.1 that it can start itself:
 *   dbpath  C:\dev\sukaan-wt\.mongo-harness   (GM_MONGO_DBPATH to override)
 *   port    27117                              (GM_MONGO_PORT to override)
 *   replica set rs0, bound to 127.0.0.1 only (Prisma transactions need a replica set).
 *
 * Usage (from the repo root):
 *   npx ts-node scripts/golden-master/local-mongo.ts up      # start + rs.initiate if needed (idempotent)
 *   npx ts-node scripts/golden-master/local-mongo.ts status
 *   npx ts-node scripts/golden-master/local-mongo.ts down    # clean shutdown
 *
 * `run.ts` calls ensureReplicaSet() itself, then drops its database and runs
 * `prisma db push --skip-generate` against it, so every run starts empty.
 */
import { spawn, spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import { MongoClient } from "mongodb";

export const GM_PORT = Number(process.env.GM_MONGO_PORT || 27117);
export const GM_DBPATH = process.env.GM_MONGO_DBPATH || path.resolve(__dirname, "..", "..", "..", ".mongo-harness");
export const GM_HOST = "127.0.0.1";
export const GM_DB_NAME = process.env.GM_DB_NAME || "sukaan_golden_master";

export function harnessDatabaseUrl(dbName = GM_DB_NAME): string {
  return `mongodb://${GM_HOST}:${GM_PORT}/${dbName}?replicaSet=rs0&directConnection=true`;
}

/** Refuse anything that is not the harness's own local mongod. */
export function assertHarnessUrl(url: string | undefined): asserts url is string {
  if (!url) throw new Error("DATABASE_URL is not set");
  const m = /^mongodb:\/\/([^/@]+@)?([^/?]+)\//.exec(url);
  if (!m) throw new Error(`Refusing DATABASE_URL that is not a plain mongodb:// URL: ${url.replace(/\/\/[^@]*@/, "//***@")}`);
  if (m[1]) throw new Error("Refusing a DATABASE_URL with credentials: the harness database is local and has none");
  if (m[2] !== `${GM_HOST}:${GM_PORT}`) {
    throw new Error(`Refusing DATABASE_URL host ${m[2]}: the golden-master harness only runs against ${GM_HOST}:${GM_PORT}`);
  }
}

function mongodBinary(): string {
  if (process.env.GM_MONGOD) return process.env.GM_MONGOD;
  const win = "C:\\Program Files\\MongoDB\\Server\\8.2\\bin\\mongod.exe";
  return fs.existsSync(win) ? win : "mongod";
}

async function tryConnect(timeoutMs = 1500): Promise<MongoClient | null> {
  const client = new MongoClient(`mongodb://${GM_HOST}:${GM_PORT}/?directConnection=true`, {
    serverSelectionTimeoutMS: timeoutMs,
    connectTimeoutMS: timeoutMs,
  });
  try {
    await client.connect();
    await client.db("admin").command({ ping: 1 });
    return client;
  } catch {
    await client.close().catch(() => {});
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Starts mongod (detached) if nothing answers on the port, then initiates rs0 if needed. */
export async function ensureReplicaSet(log: (m: string) => void = console.log): Promise<void> {
  let client = await tryConnect();
  if (!client) {
    fs.mkdirSync(GM_DBPATH, { recursive: true });
    const logPath = path.join(GM_DBPATH, "mongod.log");
    log(`  starting mongod on ${GM_HOST}:${GM_PORT} (dbpath ${GM_DBPATH})`);
    const child = spawn(
      mongodBinary(),
      ["--dbpath", GM_DBPATH, "--port", String(GM_PORT), "--replSet", "rs0", "--bind_ip", GM_HOST, "--logpath", logPath, "--logappend"],
      { detached: true, stdio: "ignore", windowsHide: true },
    );
    child.unref();
    for (let i = 0; i < 60 && !client; i++) {
      await sleep(500);
      client = await tryConnect();
    }
    if (!client) throw new Error(`mongod did not start on port ${GM_PORT}; see ${logPath}`);
  }
  try {
    const admin = client.db("admin");
    let status: { myState?: number } | null = null;
    try {
      status = (await admin.command({ replSetGetStatus: 1 })) as { myState?: number };
    } catch (err) {
      const code = (err as { codeName?: string }).codeName;
      if (code !== "NotYetInitialized") throw err;
      log("  rs.initiate()");
      await admin.command({ replSetInitiate: { _id: "rs0", members: [{ _id: 0, host: `${GM_HOST}:${GM_PORT}` }] } });
    }
    for (let i = 0; i < 60; i++) {
      status = (await admin.command({ replSetGetStatus: 1 }).catch(() => null)) as { myState?: number } | null;
      if (status?.myState === 1) return; // PRIMARY
      await sleep(500);
    }
    throw new Error("replica set rs0 did not become PRIMARY");
  } finally {
    await client.close();
  }
}

/** Drops the harness database (it must be on the harness's own mongod). */
export async function dropDatabase(url: string): Promise<void> {
  assertHarnessUrl(url);
  const client = new MongoClient(url, { serverSelectionTimeoutMS: 5000 });
  try {
    await client.connect();
    await client.db().dropDatabase();
  } finally {
    await client.close();
  }
}

/** Creates collections and indexes from prisma/schema.prisma (no client generation). */
export function pushSchema(url: string): void {
  assertHarnessUrl(url);
  const root = path.resolve(__dirname, "..", "..");
  const r = spawnSync("npx", ["prisma", "db", "push", "--skip-generate", "--accept-data-loss"], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url },
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (r.status !== 0) {
    throw new Error(`prisma db push failed (exit ${r.status}):\n${r.stdout}\n${r.stderr}`);
  }
}

export async function shutdown(): Promise<boolean> {
  const client = await tryConnect();
  if (!client) return false;
  try {
    await client.db("admin").command({ shutdown: 1 });
  } catch {
    // the connection drops as the server stops
  } finally {
    await client.close().catch(() => {});
  }
  return true;
}

if (require.main === module) {
  const cmd = process.argv[2] ?? "status";
  (async () => {
    if (cmd === "up") {
      await ensureReplicaSet();
      console.log(`mongod rs0 PRIMARY on ${GM_HOST}:${GM_PORT}`);
    } else if (cmd === "down") {
      console.log((await shutdown()) ? "mongod stopped" : "mongod was not running");
    } else {
      const c = await tryConnect();
      console.log(c ? `mongod answering on ${GM_HOST}:${GM_PORT}` : "mongod not running");
      await c?.close();
    }
  })().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
