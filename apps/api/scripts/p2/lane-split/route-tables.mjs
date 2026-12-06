#!/usr/bin/env node
/*
 * #121: EVERY HARNESS LANE'S ROUTE TABLE, read from the harness itself.
 *
 *   node route-tables.mjs --out <file.json> [--api <apps/api dir>] [--lanes a,b,c] [--port 47100]
 *        [--pg <postgresql url of an EMPTY scratch database>]
 *
 * --api defaults to the apps/api this file lives in. To take the BEFORE tables of a ref, run THIS file
 * with --api pointing at a worktree of that ref (its lane names are read from that ref's
 * lane-mounts.ts). The tables of #121's proof were taken with c7af2230's apps/api (before) and this
 * branch's (after).
 *
 * For each lane: serve-aggregate.ts is started (SUKAAN_DB=postgres on an EMPTY scratch database - a
 * route table reads no row), and its own /__harness/route-table and /__harness/identity are fetched.
 * The server is then stopped by ITS OWN PID (the child this process spawned) and nothing else.
 * A lane that does not boot is recorded with its exit code and the last lines of its log, by name.
 * Exit 0 = every lane asked for answered or was recorded; 2 = the tool itself could not run.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const API = path.resolve(arg("api", path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")));
const OUT = arg("out");
const BASE_PORT = Number(arg("port", "47100"));
const PG = arg("pg", "postgresql://sukaan:sukaan@localhost:5432/i121_boot");
if (!OUT) { console.error("usage: --out <file> [--api <dir>] [--lanes a,b] [--port n] [--pg <url>]"); process.exit(2); }

const lanesFromSource = () => {
  const text = fs.readFileSync(path.join(API, "scripts/postgres-boot/lane-mounts.ts"), "utf8");
  const m = text.match(/export const LANES = \[([^\]]*)\]/);
  if (!m) throw new Error("no LANES in lane-mounts.ts");
  return [...m[1].matchAll(/"([\w-]+)"/g)].map((x) => x[1]);
};
const LANES = arg("lanes") ? arg("lanes").split(",") : lanesFromSource();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function bootOne(lane, port) {
  const log = [];
  const child = spawn(process.execPath, ["-r", "ts-node/register/transpile-only", "-r", "tsconfig-paths/register", "scripts/postgres-boot/serve-aggregate.ts"], {
    cwd: API,
    env: { ...process.env, SUKAAN_DB: "postgres", DATABASE_URL_POSTGRES: PG, HARNESS_PORT: String(port), HARNESS_LANE: lane, JWT_SECRET_KEY: "harness-only-not-a-secret-at-least-32-characters-long", TS_NODE_PROJECT: path.join(API, "tsconfig.json") },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  const pid = child.pid;
  let exited = null;
  child.on("exit", (code) => { exited = code ?? -1; });
  child.stdout.on("data", (d) => log.push(String(d)));
  child.stderr.on("data", (d) => log.push(String(d)));
  const t0 = Date.now();
  while (exited === null && Date.now() - t0 < 180000) {
    if (log.join("").includes("LISTENING on")) break;
    await sleep(250);
  }
  const tail = log.join("").split(/\r?\n/).filter(Boolean).slice(-12);
  if (exited !== null || !log.join("").includes("LISTENING on")) {
    if (exited === null) { try { process.kill(pid); } catch {} }
    return { lane, booted: false, pid, exitCode: exited, logTail: tail };
  }
  const get = async (p) => (await fetch(`http://127.0.0.1:${port}${p}`)).json();
  const table = (await get("/__harness/route-table")).routes;
  const identity = await get("/__harness/identity");
  child.send("shutdown");
  const t1 = Date.now();
  while (exited === null && Date.now() - t1 < 15000) await sleep(100);
  if (exited === null) { try { process.kill(pid); } catch {} }
  return { lane, booted: true, pid, identity, registrations: table.length, routes: table };
}

const results = [];
let port = BASE_PORT;
for (const lane of LANES) {
  const r = await bootOne(lane, port++);
  console.error(`${lane}: ${r.booted ? `booted, ${r.registrations} registrations` : `DID NOT BOOT (exit ${r.exitCode})`} [pid ${r.pid}]`);
  results.push(r);
}
fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ tool: "scripts/p2/lane-split/route-tables.mjs (#121)", lanes: results }, null, 2) + "\n");
